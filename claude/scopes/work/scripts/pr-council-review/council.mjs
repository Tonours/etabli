import { execFile } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve as absolute } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { annotate, command, engine, files, focus, git, hash, incrementalBase, oid, prepare } from './context.mjs';
import { adjudicate, call, inspect, merge, prompt } from './readers.mjs';

process.umask(0o077);
const signal = new AbortController();
for (const name of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(name, () => signal.abort());
const flag = { type: 'boolean' };
const value = { type: 'string' };
const repoPattern = /^[\w-]+\/[\w.-]+$/;

function args() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { post: flag, replay: flag, 'intent-file': value, since: value, 'reuse-review': value, 'no-reuse': flag },
  });
  for (const key of ['intent-file', 'reuse-review', 'since']) {
    if (values[key] === '') throw Error();
    if (values[key]) values[key] = absolute(values[key]);
  }
  const [ref, other] = positionals;
  if (values.replay) {
    if (positionals.length !== 2 || !oid(ref) || !oid(other) || !values['intent-file']
        || values.post || values.since || values['reuse-review']) throw Error();
    return { base: ref, head: other, intentFile: values['intent-file'], reuse: !values['no-reuse'] };
  }
  const match = /^(?:https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/)?([1-9]\d*)\/?$/.exec(ref);
  if (!match || positionals.length > 2 || (other !== undefined && !repoPattern.test(other))
      || (match[1] && other && match[1].toLowerCase() !== other.toLowerCase()) || values['intent-file']) throw Error();
  return { repo: other || match[1], number: match[2], post: values.post,
    since: !values['no-reuse'] && values.since, reuse: !values['no-reuse'], review: values['reuse-review'] };
}

const execute = promisify(execFile);
async function gh(args, payload) {
  signal.signal.throwIfAborted();
  const task = execute('gh', args, {
    signal: signal.signal, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1' },
  });
  task.child.stdin.on('error', () => {}).end(payload && JSON.stringify(payload));
  const { stdout } = await task;
  signal.signal.throwIfAborted();
  return stdout;
}

async function api(path, payload) {
  return JSON.parse(await gh(['api', path, ...(payload ? ['--method', 'POST', '--input', '-'] : [])], payload));
}

async function current(repo, number) {
  const pr = await api('repos/' + repo + '/pulls/' + number);
  if (pr.state !== 'open' || pr.number !== Number(number)
      || pr.base.repo.full_name.toLowerCase() !== repo.toLowerCase()
      || !oid(pr.head.sha) || !oid(pr.base.sha)) throw Error('PR unavailable');
  const live = await api('repos/' + repo + '/git/ref/heads/' + pr.base.ref.split('/').map(encodeURIComponent).join('/'));
  if (!oid(live.object.sha)) throw Error('Base unavailable');
  return { head: pr.head.sha, tip: live.object.sha, branch: pr.base.ref, title: pr.title, body: pr.body || '' };
}

async function linked(repo, number, body) {
  const owner = repo.split('/')[0].toLowerCase();
  const refs = new Set();
  function add(name, n) {
    if (repoPattern.test(name) && name.split('/')[0].toLowerCase() === owner && /^[1-9]\d*$/.test(n)
        && (name.toLowerCase() !== repo.toLowerCase() || String(n) !== number))
      refs.add(name.toLowerCase() + '#' + n);
  }
  for (const [, name, n] of body.matchAll(/([\w-]+\/[\w.-]+)(?:#|\/pull\/)(\d+)/g)) add(name, n);
  const links = [], gaps = [], limits = [];
  try {
    for (let page = 1; page <= 5; page++) {
      const timeline = await api('repos/' + repo + '/issues/' + number + '/timeline?per_page=100&page=' + page);
      for (const event of timeline) {
        const issue = event.source?.issue;
        if (event.event === 'cross-referenced' && issue?.pull_request) add(issue.repository?.full_name, issue.number);
      }
      if (timeline.length < 100) break;
      if (page === 5) limits.push('timeline limited to 500 events');
    }
  } catch { gaps.push('timeline unavailable'); }
  const explicit = new Set(refs);
  for (const [, n] of body.matchAll(/(?:^|[\s([])#([1-9]\d*)\b/g)) add(repo, n);
  if (refs.size > 5) limits.push('link limit: ' + (refs.size - 5) + ' omitted');
  for (const ref of [...refs].slice(0, 5)) {
    const [name, n] = ref.split('#');
    try {
      const issue = await api('repos/' + name + '/issues/' + n).catch(error => {
        if (explicit.has(ref) || !/\(HTTP (404|410)\)/.test(error.stderr)) throw error;
        limits.push(ref + ' unconfirmed short reference');
        return {};
      });
      if (!issue.pull_request) continue;
      const pr = await api('repos/' + name + '/pulls/' + n);
      if (pr.state !== 'open' || !['OWNER', 'MEMBER', 'COLLABORATOR'].includes(pr.author_association)) continue;
      if (name !== repo.toLowerCase() && pr.base.repo?.visibility !== 'public') {
        limits.push(ref + ' restricted repository');
        continue;
      }
      if (!oid(pr.base.sha) || !oid(pr.head.sha)) throw Error();
      const patch = await gh(['api', '-H', 'Accept: application/vnd.github.diff',
        'repos/' + name + '/compare/' + pr.base.sha + '...' + pr.head.sha]);
      if (!patch) throw Error();
      if (Buffer.byteLength(patch) > 16000) { limits.push(ref + ' patch over 16000 bytes'); continue; }
      links.push({ ref, head: pr.head.sha, title: pr.title, patch });
    } catch (error) {
      if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') limits.push(ref + ' response too large');
      else gaps.push(ref + ' unavailable');
    }
  }
  return { links, gaps, limits };
}

function prior(opts, base, head) {
  if (!opts.reuse || (!opts.review && !opts.post)) return null;
  try {
    const helper = fileURLToPath(new URL('lib.sh', import.meta.url));
    const script = '. "$1"; patch=$(reuse_patch_sha "$2" "$3") || exit 1; ' +
      'if [ "$4" = auto ]; then auto_review_receipt read "$2" "$patch"; else echo "$patch"; fi';
    const result = command('bash', ['-c', script, '_', helper, base, head, opts.review ? 'manual' : 'auto']);
    if (opts.review) {
      const stat = lstatSync(opts.review);
      if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > 16000) return null;
    }
    const report = opts.review ? readFileSync(opts.review, 'utf8') : result;
    if (opts.review && !report.startsWith('patch-sha256: ' + result.trim() + '\n')) return null;
    return Buffer.byteLength(report) <= 16000 ? report : null;
  } catch { return null; }
}

async function resolve(opts) {
  if (opts.intentFile) return { base: opts.base, head: opts.head, context: { intent: readFileSync(opts.intentFile, 'utf8') } };
  const repo = (await gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).trim();
  if (!repoPattern.test(repo) || (opts.repo && opts.repo.toLowerCase() !== repo.toLowerCase()))
    throw Error('Use the PR repository');
  const { number } = opts;
  const pr = await current(repo, number);
  git('fetch', '--no-tags', '--no-write-fetch-head', 'origin', 'refs/pull/' + number + '/head', 'refs/heads/' + pr.branch);
  const base = git('merge-base', pr.tip, pr.head).trim();
  if (!oid(base)) throw Error('Invalid merge base');
  const context = { title: pr.title, body: pr.body, ...await linked(repo, number, pr.body), prior: prior(opts, base, pr.head) };
  return { repo, number, pr, base, tip: pr.tip, head: pr.head, context };
}

function payload(head, findings) {
  const comments = findings.map(({ path, anchor, severity, trigger, impact, fix }) => {
    const body = '[' + severity + '] ' + trigger + ' ' + impact + '\n\n' + fix;
    if (/@|https?:|<!--|!\[|\]\(|\b(?:claude|sonnet|glm|anthropic|openai|codex)\b/i.test(body))
      throw Error('Unsafe comment text');
    return { path, line: Number(anchor.slice(1)), side: anchor[0] === 'R' ? 'RIGHT' : 'LEFT', body };
  });
  return { commit_id: head, event: 'COMMENT', body: 'Please check the following issues.', comments };
}

async function run(opts, dir, report) {
  if (git('rev-parse', '--show-prefix').trim()) process.chdir(git('rev-parse', '--show-toplevel').trimEnd());
  const { repo, number, pr, base, tip, head, context } = await resolve(opts);
  const target = { version: 2, engine, repo, number, base, tip, head, context: hash(JSON.stringify(context)) };
  Object.assign(report, target);
  const paths = files(base, head);
  const from = incrementalBase(opts.since, target, paths);
  report.analysis = { hits: 0, misses: 0 };
  const pack = prepare(from, head, from === base ? paths : files(from, head), { cache: opts.reuse !== false, stats: report.analysis });
  report.mode = from === base ? 'full' : 'delta';
  report.from = from;
  report.paths = pack.changes.map(c => c.path);
  report.digest = hash(JSON.stringify(pack));
  report.references = pack.references.state;
  report.sample = { limits: pack.references.limits, maxHitsPerFile: pack.references.maxHitsPerFile,
    shortenedRules: pack.rules.filter(r => r.truncated).map(r => r.path) };
  report.gaps = context.gaps ?? [];
  report.linkLimits = context.limits ?? [];
  report.prior = Boolean(context.prior);
  const roles = ['logic', 'intent'];
  const results = await Promise.allSettled(roles.map(role =>
    call(role, prompt(role, pack, context), dir, signal.signal, res => inspect(res, pack, role))));
  const candidates = merge(results.flatMap(r => r.status === 'fulfilled' ? [r.value.findings] : []));
  report.candidates = candidates.length;
  if (results.some(r => r.status === 'rejected' || !r.value.complete)) {
    report.partial = { findings: candidates, readers: results.map((r, i) => ({ role: roles[i], complete: r.status === 'fulfilled' && r.value.complete, rejected: r.status === 'fulfilled' ? r.value.rejected : null })) };
    throw results.find(r => r.status === 'rejected')?.reason ?? Error('Incomplete inspection');
  }
  const decisions = candidates.length
    ? await call('verify', prompt('verify', focus(from, head, pack, candidates), context, candidates), dir, signal.signal, res => adjudicate(res, candidates))
    : [];
  signal.signal.throwIfAborted();
  report.decisions = decisions;
  const confirmed = decisions.filter(d => d.status === 'confirmed');
  const uncertain = decisions.some(d => d.status === 'uncertain') || pack.references.state === 'unavailable' || report.gaps.length > 0;
  let review;
  if (pr && confirmed.length && !uncertain) {
    try {
      review = payload(head, confirmed);
      // A reviewable PR has at most 80 paths, so one 100-file page covers all anchors.
      const remote = await api('repos/' + repo + '/pulls/' + number + '/files?per_page=100');
      for (const item of confirmed) {
        const file = remote.find(row => row.filename === item.path);
        if (!file?.patch || (from !== base && item.anchor.startsWith('L'))
            || !annotate(item.path, file.patch).anchors.includes(item.anchor))
          throw Error('Comment outside the GitHub patch');
      }
    } catch (error) {
      report.withheld = ['Unsafe comment text', 'Comment outside the GitHub patch'].includes(error.message)
        ? error.message : 'Cannot check comment locations';
      if (opts.post) throw error;
    }
  }
  if (pr && !report.gaps.length) {
    const next = await linked(repo, number, pr.body);
    if (next.gaps.length || JSON.stringify(context.links) !== JSON.stringify(next.links)
        || JSON.stringify(context.limits) !== JSON.stringify(next.limits))
      throw Error('Linked evidence changed');
  }
  if (pr && JSON.stringify(pr) !== JSON.stringify(await current(repo, number))) throw Error('Target moved');
  signal.signal.throwIfAborted();
  if (uncertain) return 'UNCERTAIN';
  if (!confirmed.length) return 'GO';
  if (opts.post) {
    report.publication = 'attempted';
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
    const posted = await api('repos/' + repo + '/pulls/' + number + '/reviews', review);
    report.responseId = posted.id;
    if (!posted.id || posted.commit_id !== head || posted.state !== 'COMMENTED') throw Error('Check publication manually');
    report.posted = posted.id;
    report.publication = 'confirmed';
  }
  return 'FINDINGS';
}

let opts;
try { opts = args(); } catch {
  console.error('Use run.sh <PR> [owner/repo] [--post] [--since FILE] [--reuse-review FILE|--no-reuse] or --replay BASE HEAD --intent-file FILE');
  process.exit(2);
}
let dir;
const report = { verdict: 'INCOMPLETE', publication: 'none', posted: null };
const started = Date.now();
try {
  dir = mkdtempSync(join(tmpdir(), 'pr-council-'));
  console.error('Council reports: ' + dir);
  report.verdict = await run(opts, dir, report);
} catch (error) {
  report.error = signal.signal.aborted ? 'cancelled'
    : error instanceof SyntaxError ? 'invalid JSON'
    : error.code || (error.message.startsWith('Command failed') ? 'command failed' : error.message);
}
report.elapsedMs = Date.now() - started;
try { if (dir) writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2)); }
catch (error) {
  report.verdict = 'INCOMPLETE';
  report.reportError = error.code || 'report write failed';
  report.error ??= report.reportError;
}
console.log(JSON.stringify(report));
process.exitCode = { GO: 0, FINDINGS: 1, UNCERTAIN: 4, INCOMPLETE: 4 }[report.verdict];
