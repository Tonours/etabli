import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commentable, parseFindings, passApproval, reviewPayload } from '../skills/shared/pr-council-review/run.mjs';

const script = fileURLToPath(new URL('../skills/shared/pr-council-review/run.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'pr-review-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const finding = (line, extra = {}) => ({ file: 'lib.js', line, summary: 'Wrong default', failure_scenario: 'empty input', severity: 'important', ...extra });
const json = (list) => `Reviewed.\n\n\`\`\`json\n${JSON.stringify(list, null, 1)}\n\`\`\`\n`;

// Fake gh and claude: they log every call, so a test can prove that nothing was written.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const { FIX, HEAD, BASE, SCENE } = process.env;
const args = process.argv.slice(2);
fs.appendFileSync(FIX + '/gh.log', args.join(' ') + '\\n');
if (args[0] === 'repo') console.log('org/repo');
else if (args[0] === 'api' && args[1] === 'user') console.log('reviewer');
else if (args[0] === 'api' && args[1].endsWith('/reviews?per_page=100')) {
  const at = new Date().toISOString();
  const verify = fs.existsSync(FIX + '/work.log') && JSON.parse(fs.readFileSync(FIX + '/work.log')).args[1].startsWith('/acme:verify ');
  const action = process.env.WORK_STATE === 'APPROVED' ? 'Approved' : 'Changes requested';
  const stamp = fs.existsSync(FIX + '/stamp') ? fs.readFileSync(FIX + '/stamp', 'utf8') : '';
  const body = SCENE.startsWith('pass') || SCENE === 'findings' ? process.env.PASS_BODY.replaceAll('STAMP', stamp).replaceAll('SHA', HEAD) : SCENE === 'blocked-comment' ? '<!-- acme:v1 {"kind":"run","by_tag":{"must-fix":1}} -->' : SCENE === 'manual' ? 'LGTM' : action + ' after /' + (verify ? 'verify' : 'validate') + ' run 7-' + stamp + '-reviewer' + (verify ? '-verify' : '') + ': result';
  const own = process.env.WORK_STATE && fs.existsSync(FIX + '/work.log') ? [{ user: { login: 'reviewer' }, id: 42, body, commit_id: SCENE === 'wrong-head' ? BASE : HEAD, state: process.env.WORK_STATE, submitted_at: at, html_url: 'https://example.test/work' }] : [];
  if (own.length && SCENE === 'pass-beside') own.push({ ...own[0], id: 43, body: 'LGTM', html_url: 'https://example.test/other' });
  console.log(JSON.stringify([[{ user: { login: 'reviewer' }, state: 'APPROVED', submitted_at: '2020-01-01T00:00:00Z', html_url: 'old' }, ...own]]));
}
else if (args[0] === 'issue' && process.env.RUNS_LIST === 'refused') process.exit(1);
else if (args[0] === 'issue') console.log(args.includes('acme/records') && args.includes('records') ? '[{"number":3},{"number":2}]' : '[]');
else if (args[1]?.startsWith('repos/acme/records/issues/2/comments?since=')) process.exit(1);
else if (args[1]?.startsWith('repos/acme/records/issues/3/comments?since=')) {
  const { RECORD, RECORD_BY } = process.env;
  const stamp = fs.readFileSync(FIX + '/stamp', 'utf8');
  console.log(JSON.stringify([RECORD ? [{ user: { login: RECORD_BY }, body: 'Filed\\n' + RECORD.replaceAll('STAMP', stamp).replaceAll('SHA', HEAD) }] : []]));
}
else if (args[0] === 'pr') {
  const again = fs.existsSync(FIX + '/claude.log') || (SCENE === 'pass-moved' && fs.existsSync(FIX + '/work.log'));
  console.log(JSON.stringify({ state: SCENE === 'merged' || (again && SCENE === 'closed') ? 'MERGED' : 'OPEN', baseRefName: 'main', baseRefOid: BASE,
    headRefOid: SCENE === 'stale' || (again && (SCENE === 'moved' || SCENE === 'pass-moved')) ? BASE : HEAD, title: 'Purpose', body: 'Why it matters', url: 'u', isCrossRepository: SCENE === 'fork', author: { login: SCENE === 'own' ? 'reviewer' : 'author' } }));
} else if (SCENE === 'refused') { console.error('HTTP 422'); process.exit(1); }
else { const post = fs.readFileSync(0, 'utf8'); fs.writeFileSync(FIX + '/post.json', post); const state = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }[JSON.parse(post).event];
  console.log(JSON.stringify({ html_url: 'https://example.test/review', state: SCENE === 'pass-unconfirmed' ? 'PENDING' : state })); }
`;
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { FIX, SCENE, REPLY } = process.env;
const argv = process.argv.slice(2);
if (argv[0] === 'plugin') {
  console.log(JSON.stringify([{ id: 'acme@broken', enabled: true, errors: ['cache-miss'], installPath: FIX + '/nowhere' }, { id: 'acme@ok', enabled: true, installPath: FIX + '/plugin' }]));
  process.exit(0);
}
if (argv[1].startsWith('/acme:')) {
  const { ETABLI_REVIEW_HEAD, ACME_AUTO_VERDICT, ACME_UNATTENDED, GITHUB_ACTIONS = null } = process.env;
  fs.writeFileSync(FIX + '/stamp', new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14));
  fs.writeFileSync(FIX + '/work.log', JSON.stringify({ args: argv, cwd: process.cwd(), ETABLI_REVIEW_HEAD, ACME_AUTO_VERDICT, ACME_UNATTENDED, GITHUB_ACTIONS }));
  console.log(JSON.stringify({ subtype: 'success', is_error: false, result: 'approved after the run\\n' + (process.env.REPORTED ?? '').replaceAll('STAMP', fs.readFileSync(FIX + '/stamp', 'utf8')).replaceAll('SHA', process.env.HEAD), total_cost_usd: 0.3 }));
  process.exit(0);
}
fs.writeFileSync(FIX + '/claude.log', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), lib: fs.readFileSync('lib.js', 'utf8'),
  rules: ['CLAUDE.md', 'sub/AGENTS.md', '.claude/rules/new.md'].map((name) => fs.existsSync(name) ? fs.readFileSync(name, 'utf8') : null),
  log: execFileSync('git', ['log', '-1', '--format=%B'], { encoding: 'utf8' }) }));
if (SCENE === 'hang') setTimeout(() => {}, 60000);
else {
  console.log(JSON.stringify({ subtype: SCENE === 'budget' ? 'error_max_budget_usd' : 'success', is_error: false, result: REPLY, total_cost_usd: 0.1,
    permission_denials: SCENE === 'denied' ? [{ tool_name: 'Bash', tool_input: { command: 'curl x' } }] : [] }));
  process.exit(SCENE === 'exit' ? 1 : 0);
}
`;

function fixture(scene, reply) {
  const dir = mkdtempSync(join(root, 'case-'));
  const clone = join(dir, 'clone');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8' }).trim();
  const origin = join(dir, 'origin');
  mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  mkdirSync(join(origin, 'sub'));
  mkdirSync(join(origin, '.claude/rules'), { recursive: true });
  const commit = (text, rules) => {
    writeFileSync(join(origin, 'lib.js'), text);
    if (rules) for (const name of rules) writeFileSync(join(origin, name), text);
    git(origin, 'add', '-A');
    git(origin, 'commit', '-q', '-m', 'wip');
    return git(origin, 'rev-parse', 'HEAD');
  };
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const BASE = commit(`${lines.join('\n')}\n`, ['CLAUDE.md']);
  git(origin, 'checkout', '-q', '-b', 'topic');
  commit('draft\n', ['CLAUDE.md', 'sub/AGENTS.md', '.claude/rules/new.md']);
  const HEAD = commit(`${['new 1', ...lines.slice(1)].join('\n')}\n`);
  git(origin, 'update-ref', 'refs/pull/7/head', HEAD);
  git(origin, 'checkout', '-q', 'main');
  git(dir, 'clone', '-q', origin, clone);
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'tmp'));
  for (const [name, body] of [['gh', FAKE_GH], ['claude', FAKE_CLAUDE]]) {
    writeFileSync(join(dir, 'bin', name), body);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  const env = { ...process.env, FIX: dir, HEAD, BASE, SCENE: scene, REPLY: reply,
    ETABLI_WORK_ORGS_FILE: join(dir, 'work-orgs'), PR_REVIEW_WORK_CONFIG: join(dir, 'work-review.json'), TMPDIR: join(dir, 'tmp'), PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };
  delete env.PR_REVIEW_CLAUDE;
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  const cleaned = () => {
    assert.deepEqual(readdirSync(join(dir, 'tmp')), []);
    assert.equal(git(clone, 'worktree', 'list').split('\n').length, 1);
  };
  return { clone, env, read, cleaned, HEAD, BASE };
}

function review(scene, reply, args = ['7'], env = {}) {
  const f = fixture(scene, reply);
  const child = spawnSync(process.execPath, [script, ...args], { cwd: f.clone, env: { ...f.env, ...env }, encoding: 'utf8' });
  f.cleaned();
  return { ...f, status: child.status, stderr: child.stderr, outcome: JSON.parse(child.stdout.trim().split('\n').at(-1) || 'null'),
    post: f.read('post.json') && JSON.parse(f.read('post.json')) };
}

test('a dry run reports findings and writes nothing', () => {
  const r = review('ok', json([finding(1)]), ['7', '--dry-run']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.outcome, { verdict: 'FINDINGS', findings: 1, head: r.HEAD, review_url: null, cost_usd: 0.1, denied: 0 });
  assert.doesNotMatch(r.read('gh.log'), /^api/m);
});

test('claude reviews the whole PR as one commit, with no settings, hooks, web or edits', () => {
  const r = review('ok', json([]), ['https://github.com/org/repo/pull/7', '--model', 'claude-sonnet-5-5', '--effort', 'high']);
  const { args, lib, log } = JSON.parse(r.read('claude.log'));
  assert.equal(args[1], `/code-review high ${r.BASE}...HEAD`);
  assert.match(lib, /^new 1\nline 2\n/);
  assert.equal(log.trim(), 'Purpose\n\nWhy it matters');
  const value = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(value('--model'), 'claude-sonnet-5-5');
  assert.equal(value('--setting-sources'), '');
  assert.equal(value('--settings'), '{"disableAllHooks":true}');
  assert.equal(value('--allowedTools'), 'Agent,Skill');
  assert.equal(value('--disallowedTools'), 'WebFetch,WebSearch,Edit,Write,NotebookEdit');
  assert.ok(args.includes('--strict-mcp-config'));
});

test('the measured model and effort are the defaults', () => {
  const { args } = JSON.parse(review('ok', json([])).read('claude.log'));
  assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-6');
  assert.equal(args[args.indexOf('--effort') + 1], 'medium');
});

test('the PR cannot change the rules of its own review', () => {
  const { read, BASE, clone } = review('ok', json([]));
  const base = execFileSync('git', ['show', `${BASE}:CLAUDE.md`], { cwd: clone, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(read('claude.log')).rules, [base, null, null]);
});

test('the default adds one comment review pinned to the head when it finds something', () => {
  const r = review('ok', json([finding(1), finding(18), finding(3, { file: 'other.js' })]));
  assert.equal(r.status, 1);
  assert.equal(r.outcome.review_url, 'https://example.test/review');
  assert.equal(r.post.event, 'COMMENT');
  assert.equal(r.post.commit_id, r.HEAD);
  assert.deepEqual(r.post.comments.map(({ path, line, side }) => [path, line, side]), [['lib.js', 1, 'RIGHT']]);
  assert.equal(r.post.body, [
    `Reviewed \`${r.HEAD.slice(0, 7)}\`: 3 must fix posted, 2 outside the diff below.`,
    '**Applies to:** `lib.js:18`\n**Must fix**: Wrong default\n<details><summary>Failure scenario</summary>\n\nempty input\n</details>',
    '**Applies to:** `other.js:3`\n**Must fix**: Wrong default\n<details><summary>Failure scenario</summary>\n\nempty input\n</details>',
  ].join('\n\n'));
  assert.equal(r.post.comments[0].body, '**Must fix**: Wrong default\n<details><summary>Failure scenario</summary>\n\nempty input\n</details>');
  assert.doesNotMatch(JSON.stringify(r.post), /claude|opus|sonnet/i);
  assert.equal(r.read('gh.log').match(/^api/gm).length, 1);
  assert.equal(r.post.event, 'COMMENT');
});

test('a clean review approves the reviewed head', () => {
  const r = review('ok', json([]), ['7', '--post']);
  assert.equal(r.status, 0);
  assert.equal(r.outcome.verdict, 'CLEAN');
  assert.equal(r.outcome.review_url, 'https://example.test/review');
  assert.equal(r.post.event, 'APPROVE');
  assert.equal(r.post.commit_id, r.HEAD);
  assert.equal(r.post.body, `Approved after review of \`${r.HEAD.slice(0, 7)}\`: no finding posted.`);
});

test('a clean review of the reviewer own PR posts nothing', () => {
  const r = review('own', json([]));
  assert.equal(r.status, 0);
  assert.equal(r.outcome.verdict, 'CLEAN');
  assert.equal(r.post, '');
});

test('a clean dry run approves nothing', () => {
  const r = review('ok', json([]), ['7', '--dry-run']);
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.read('gh.log'), /^api/m);
});

for (const [scene, reply, error] of [
  ['moved', json([finding(1)]), /moved or closed/],
  ['closed', json([finding(1)]), /moved or closed/],
  ['stale', json([finding(1)]), /GitHub says/],
  ['ok', 'Looks good to me.', /cannot read/],
  ['budget', json([]), /without a complete result/],
  ['exit', json([]), /without a complete result/],
]) {
  test(`${scene} / ${String(error)} is INCOMPLETE and posts nothing`, () => {
    const r = review(scene, reply, ['7', '--post']);
    assert.equal(r.status, 4);
    assert.equal(r.outcome.verdict, 'INCOMPLETE');
    assert.match(r.outcome.error, error);
    assert.equal(r.outcome.review_url, null);
    assert.doesNotMatch(r.read('gh.log'), /^api/m);
  });
}

test('a failed write is INCOMPLETE, tried once, and asks for a manual check', () => {
  const r = review('refused', json([finding(1)]), ['7', '--post']);
  assert.equal(r.status, 4);
  assert.match(r.outcome.review_url, /^unknown/);
  assert.equal(r.read('gh.log').match(/^api/gm).length, 1);
});

test('denied calls are counted and shown', () => {
  const r = review('denied', json([]));
  assert.equal(r.outcome.denied, 1);
  assert.match(r.stderr, /denied: Bash .*curl x/);
});

// The marker a finished verification closes with.
const CLOSING = { kind: 'verification-run', run: '7-STAMP-reviewer-verify', pr: 7, repo: 'org/repo', sha: 'SHA', reviewed: 1, verdicts: { closed: 1, reopened: 0, accepted: 0, declined: 0 }, regressions: 0 };
const closing = (marker) => `<!-- acme:v1 ${JSON.stringify(marker)} -->`;

const WORK = { plugin: 'acme', review: 'validate', verify: 'verify', env: { ACME_AUTO: '1' }, fork_env: { ACME_NO_EXEC: '1' } };

function workRun(scene, { fleet = false, findings = [], pointers = [], state = '', unattended = false, ci = false, reviewed = 0, marker, record = CLOSING, recordBy = 'reviewer', reported = '', args = ['7'], config = WORK, env: extra = {} } = {}) {
  const f = fixture(scene, json([]));
  writeFileSync(f.env.ETABLI_WORK_ORGS_FILE, '# work\nOrg\n');
  if (config) writeFileSync(f.env.PR_REVIEW_WORK_CONFIG, JSON.stringify(config));
  const plugin = join(f.env.FIX, 'plugin', 'scripts');
  mkdirSync(join(plugin, 'lib'), { recursive: true });
  // Findings with 'from' appear on the PR once the run ended, and 'after' is what that run changes on one.
  writeFileSync(join(plugin, 'finding-set.mjs'), `import { existsSync, readFileSync } from 'node:fs';
const { FIX, FINDING_SET } = process.env;
const ran = existsSync(FIX + '/work.log');
const stamp = ran ? readFileSync(FIX + '/stamp', 'utf8') : '';
const set = JSON.parse(FINDING_SET.replaceAll('STAMP', stamp).replaceAll('SHA', '${f.HEAD}'));
const now = (rows) => rows.filter(({ from }) => !from || ran).map(({ after, ...row }) => ran ? { ...row, ...after } : row);
set.findings = now(set.findings);
set.ticket_pointers = now(set.ticket_pointers);
console.log(JSON.stringify(set));
`);
  writeFileSync(join(plugin, 'reviewed-at-sha.mjs'), `process.exit(process.argv.slice(2).join(' ') === '--repo org/repo --pr 7 --sha ${f.HEAD}' ? ${reviewed} : 9);\n`);
  // The plugin's own rules: its isOpen reads its verdicts and ignores what GitHub says of the thread, and a bot's
  // comment counts from its leading severity.
  writeFileSync(join(plugin, 'lib', 'index.mjs'), `export const RUNS_REPO = 'acme/records', RUNS_LABEL = 'records', PREFERENCES = ['Preferential', 'Code style'];
export const atOrAboveFloor = (f) => ['Must fix', 'Should fix', 'Violates conventions'].includes(f.tag) || (!f.tag && f.author.endsWith('[bot]') && /^[^\\p{L}\\n]*(critical|high)\\b/iu.test(f.body));
export const isOpen = (f) => !['closed', 'accepted'].includes(f.verdict) && !(PREFERENCES.includes(f.tag) && !f.answered);\n`);
  const env = { ...f.env, FINDING_SET: JSON.stringify({ author: 'author', findings, ticket_pointers: pointers }), RECORD: record && closing(record), RECORD_BY: recordBy, REPORTED: reported && closing(reported), WORK_STATE: state, PASS_BODY: scene === 'findings' ? `Spec: read.\n${runMarker(marker)}` : passBody(marker), GITHUB_ACTIONS: ci ? 'true' : '', ACME_UNATTENDED: unattended ? '1' : '', ...extra };
  if (fleet) {
    env.FLEET_SESSION_ID = 'fixture';
    if (fleet !== 'legacy') args = [...args, '--fleet-head', fleet === 'stale' ? f.BASE : f.HEAD];
  } else delete env.FLEET_SESSION_ID;
  delete env.ACME_NO_EXEC;
  delete env.ACME_AUTO_VERDICT;
  const child = spawnSync(process.execPath, [script, ...args], { cwd: f.clone, env, encoding: 'utf8' });
  return { ...f, status: child.status, outcome: JSON.parse(child.stdout.trim().split('\n').at(-1) || 'null'),
    work: f.read('work.log') && JSON.parse(f.read('work.log')) };
}

const open = (acted, change = {}) => ({ author: 'Reviewer', run: 'r1', tag: 'Must fix', verdict: null, judged_verdict: null, answered: Boolean(acted), resolved: false, resolved_by: null, thread_id: 't1', acted_since_last_word: acted, ...change });

// The plugin resolves the thread of the finding it closes, as the account that verified it, and dates every reply.
const ruled = (verdict, { by = 'reviewer', at = '2020-01-01T00:00:00Z', ...change } = {}) => ({ verdict, judged_verdict: by === 'author' ? null : verdict, verdict_reply: 9, replies: [{ comment_id: 9, author: by, created_at: at }],
  acted_since_last_word: false, resolved: verdict !== 'reopened', resolved_by: verdict === 'reopened' ? null : by, ...change });
const DURING = '2999-01-01T00:00:00Z';
const FIXED = { after: ruled('closed', { at: DURING }) };
const STILL = { after: ruled('reopened', { at: DURING }) };

const AUTO = { ...WORK, env: { ACME_UNATTENDED: '1', ACME_AUTO_VERDICT: '1' } };

test('Fleet requires the requested head and never replays a saved payload', () => {
  const r = workRun('pass', { fleet: true, config: AUTO, state: 'COMMENTED' });
  assert.equal(r.status, 0);
  assert.equal(r.work.args[1], '/acme:validate u');
  for (const opts of [{ fleet: 'stale' }, { fleet: 'legacy' }, { fleet: true, config: null }]) {
    const stopped = workRun('pass', { config: AUTO, state: 'COMMENTED', ...opts });
    assert.equal(stopped.status, 4);
    assert.equal(stopped.work, '');
    assert.equal(stopped.read('post.json'), '');
  }
});

const SMALL = { tier: 'small', security: 'clean', by_tag: { 'must-fix': 0, 'should-fix': 0, preferential: 0, 'violates-conventions': 0, 'code-style': 0 },
  lenses: { linear: 'ran', conventions: 'ran', adrs: 'ran', ecosystem: 'ran', correctness: 'inline', maintainability: 'inline' } };

const RUN = '7-STAMP-reviewer';
const runMarker = (marker = SMALL) => `<!-- acme:v1 ${JSON.stringify({ kind: 'run', run: RUN, sha: 'SHA', ...marker })} -->`;

function passBody(marker) {
  return `Passed /validate run ${RUN}: nothing blocking posted, 0 preferential or code style, 0 suppressed below \`all\`. Small tier: correctness was read inline.\n${runMarker(marker)}`;
}

const posted = (tag, change = {}) => open(false, { run: '7-STAMP-reviewer', tag, from: 'run', ...change });
const auto = (scene, opts) => {
  const r = workRun(scene, { fleet: true, config: AUTO, state: 'COMMENTED', ...opts });
  return { ...r, post: r.read('post.json') && JSON.parse(r.read('post.json')) };
};
const approved = (r, message) => {
  assert.equal(r.status, 0, message);
  assert.equal(r.outcome.verdict, 'CLEAN', message);
  assert.equal(r.post.event, 'APPROVE', message);
  assert.equal(r.post.commit_id, r.HEAD, message);
  assert.equal(r.outcome.review_url, 'https://example.test/review', message);
};
const changes = (r, count, message) => {
  assert.equal(r.status, 1, message);
  assert.equal(r.outcome.verdict, 'FINDINGS', message);
  assert.equal(r.outcome.findings, count, message);
  assert.equal(r.post.event, 'REQUEST_CHANGES', message);
  assert.equal(r.post.commit_id, r.HEAD, message);
  assert.equal(r.outcome.review_url, 'https://example.test/review', message);
};

test('the plugin only comments, whatever the machine settings, and the runner posts the verdict', () => {
  const r = auto('pass');
  assert.equal(r.work.ETABLI_REVIEW_HEAD, r.HEAD);
  assert.equal(r.work.ACME_AUTO_VERDICT, '0');
  assert.equal(r.work.ACME_UNATTENDED, '1');
  assert.deepEqual(JSON.parse(r.work.args[r.work.args.indexOf('--settings') + 1]), { env: { ACME_UNATTENDED: '1', ACME_AUTO_VERDICT: '0' }, disableAllHooks: true });
  assert.equal(r.work.args.includes('bypassPermissions'), false);
  approved(r);
  assert.match(r.post.body, /^Approved after \/validate run 7-\d{14}-reviewer: nothing blocking posted, 0 preferential[^\n]*$/);
});

test('a requested review of a head already reviewed is forced and ends in a verdict', () => {
  // 2: the plugin cannot read its record. It may still stop on it, forced or not.
  for (const reviewed of [1, 2, 4]) {
    const r = auto('pass', { reviewed });
    assert.equal(r.work.args[1], '/acme:validate u --force');
    approved(r);
  }
  changes(auto('findings', { reviewed: 1, findings: [posted('Should fix')] }), 1);
  assert.equal(workRun('ok', { reviewed: 4 }).outcome.command, '/acme:validate u --force');
  assert.equal(workRun('ok', { reviewed: 4, args: ['7', '--dry-run'] }).outcome.command, '/acme:validate u --dry-run --force');
  assert.equal(workRun('ok', { reviewed: 4, findings: [open(true)] }).outcome.command, '/acme:verify u');
});

test('every blocking finding still open requests changes, whoever posted it and whatever the run says', () => {
  const other = open(true, { author: 'another' });
  for (const findings of [[open(false)], [other], [open(false), other], [open(false, { tag: 'Violates conventions' })], [open(false, { tag: null })], [posted('Must fix')], [posted('Must fix', { author: 'another' })]]) {
    for (const scene of ['pass', 'findings']) {
      const r = auto(scene, { findings });
      assert.equal(r.work.args[1], '/acme:validate u');
      changes(r, findings.length, `${scene} ${JSON.stringify(findings)}`);
    }
  }
  assert.equal(auto('pass', { findings: [open(false)] }).post.body, 'Changes requested: 1 blocking finding is open.');
  assert.equal(auto('pass', { findings: [open(false), other] }).post.body, 'Changes requested: 2 blocking findings are open, 1 from another reviewer.');
});

test('preferences left open, settled findings and unmarked comments do not hold an approval', () => {
  approved(auto('pass', { findings: [posted('Preferential', { answered: true }), open(false, { tag: 'Code style' }), open(false, ruled('closed')), open(false, ruled('accepted', { thread_id: null, resolved: null, resolved_by: null })), open(false, { run: null, tag: null }), open(false, { run: null, tag: 'Preferential' })] }));
  approved(auto('pass-beside'));
});


test('findings the author acted on, or of unknown activity, are verified, then judged on what stays open', () => {
  for (const acted of [true, null]) {
    const r = auto('ok', { findings: [open(acted, FIXED)] });
    assert.equal(r.work.args[1], '/acme:verify u');
    approved(r);
    assert.equal(r.post.body, 'Approved after verification: no blocking finding is open.');
    changes(auto('ok', { findings: [open(acted, STILL)] }), 1);
  }
  changes(auto('ok', { findings: [open(true, FIXED), open(true, { author: 'another' })] }), 1);
  changes(auto('ok', { findings: [open(true, FIXED), posted('Should fix')] }), 1);
});

test('only the end marker of this verification, on this head, proves that it finished', () => {
  const findings = [open(true, FIXED)];
  approved(auto('ok', { findings, record: null, reported: CLOSING }));
  approved(auto('ok', { findings, record: { ...CLOSING, run: '7-STAMP-Reviewer-verify', sha: 'SHA' } }));
  for (const change of [{ sha: 'b'.repeat(40) }, { repo: 'org/other' }, { pr: 8 }, { kind: 'run' }, { run: '7-20200101000000-reviewer-verify' }, { run: '7-STAMP-another-verify' }, { run: '8-STAMP-reviewer-verify' }, { run: '7-STAMP-reviewer' },
    { regressions: undefined }, { reviewed: 2 }, { stopped: 'timeout' }]) {
    const marker = { ...CLOSING, ...change };
    for (const opts of [{ record: marker }, { record: null, reported: marker }]) {
      const r = auto('ok', { findings, ...opts });
      assert.equal(r.status, 4, JSON.stringify(change));
      assert.equal(r.post, '');
      assert.equal(r.outcome.review_url, null);
    }
  }
  for (const opts of [{ record: null }, { recordBy: 'another' }]) assert.equal(auto('ok', { findings, ...opts }).post, '');
  // Stopped before ruling on anything, it says nothing of this head, whatever else is open.
  const timeout = { ...CLOSING, stopped: 'timeout', reviewed: 0, verdicts: { closed: 0, reopened: 0, accepted: 0, declined: 0 } };
  for (const opts of [{ record: null }, { record: timeout }, { record: null, reported: timeout }]) {
    for (const other of [open(true), open(false), posted('Must fix')]) {
      const r = auto('ok', { findings: [open(true, FIXED), other], ...opts });
      assert.equal(r.status, 4);
      assert.equal(r.post, '');
    }
  }
  changes(auto('ok', { findings: [open(true, FIXED), open(true)] }), 1);
});

test('a regression the verification could not post requests changes', () => {
  const r = auto('ok', { findings: [open(true, FIXED)], record: { ...CLOSING, regressions: 1 } });
  changes(r, 1);
  assert.equal(r.post.body, 'Changes requested: the verification found 1 regression not open as a finding here.');
  changes(auto('ok', { findings: [open(true, FIXED), posted('Must fix')], record: { ...CLOSING, regressions: 1 } }), 1);
});

test('a preference never selects a verification nor holds a verdict', () => {
  const preference = open(true, { tag: 'Preferential' });
  const r = auto('pass', { findings: [preference] });
  assert.equal(r.work.args[1], '/acme:validate u');
  approved(r);
  approved(auto('ok', { findings: [open(true, FIXED), preference] }));
});

test('a thread its reviewer or this account resolved is settled, one the PR author resolved is not', () => {
  const resolved = (author, resolvedBy) => [open(false, { author, resolved: true, resolved_by: resolvedBy })];
  for (const [author, by] of [['Reviewer', 'reviewer'], ['another', 'Another'], ['another', 'reviewer']]) approved(auto('pass', { findings: resolved(author, by) }), `${author} ${by}`);
  for (const [author, by] of [['Reviewer', 'author'], ['another', 'author'], ['another', 'third'], ['another', null]]) changes(auto('pass', { findings: resolved(author, by) }), 1, `${author} ${by}`);
  approved(auto('pass', { findings: [...resolved('another', 'another'), open(true, { ...FIXED, thread_id: 't2' })] }));
});

test('only a ruling by someone else than the PR author, not reopened since, settles a finding', () => {
  const by = { author: 'another' };
  for (const [name, change] of Object.entries({
    'thread reopened by hand after the ruling': ruled('closed', { resolved: false, resolved_by: null }),
    'closed by the PR author alone': ruled('closed', { by: 'author' }),
    'closed by the PR author after another member reopened it': ruled('closed', { by: 'author', judged_verdict: 'reopened' }),
    'closed by another member, then reopened by the PR author': ruled('reopened', { by: 'author', judged_verdict: 'closed' }),
    'found in a review body, closed by another member, then reopened by the PR author': ruled('reopened', { by: 'author', judged_verdict: 'closed', resolved: null }),
    'found in a review body by the PR author, closed by another, reopened by them': { author: 'author', ...ruled('reopened', { by: 'author', judged_verdict: 'closed', resolved: null }) },
    'found and resolved by the PR author, reopened by another': { author: 'author', ...ruled('reopened', { resolved: true, resolved_by: 'author' }) },
    'found by the PR author, still open': { author: 'author' },
    'a person tagged it without a plugin run': { run: null },
    'the same, resolved by the PR author': { run: null, resolved: true, resolved_by: 'author' },
  })) changes(auto('pass', { findings: [open(false, { ...by, ...change })] }), 1, name);
  for (const [name, change] of Object.entries({
    'ruled by another member, its thread resolved by the PR author': ruled('closed', { resolved_by: 'author' }),
    'resolved by the person who tagged it': { run: null, resolved: true, resolved_by: 'another' },
    'found and closed by the PR author': { author: 'author', ...ruled('closed', { by: 'author', resolved: null, resolved_by: null }) },
    'found, reopened then resolved by the PR author': { author: 'author', ...ruled('reopened', { by: 'author', resolved: true, resolved_by: 'author' }) },
    'reopened by a verification, then resolved by hand by its reviewer': ruled('reopened', { resolved: true, resolved_by: 'another' }),
    'closed by an application, which the finding set does not count as a judge': ruled('closed', { by: 'checker[bot]', judged_verdict: null, resolved: null, resolved_by: null }),
    'closed by another member, then by the PR author': ruled('closed', { by: 'author', judged_verdict: 'closed', resolved_by: 'reviewer' }),
    'resolved by the bot that posted it': { author: 'helper[bot]', resolved: true, resolved_by: 'helper' },
  })) approved(auto('pass', { findings: [open(false, { ...by, ...change })] }), name);
  // The verification rules on neither of them, so a new review reads the head instead.
  for (const change of [{ run: null }, ruled('closed', { resolved: false, acted_since_last_word: true })]) {
    const r = auto('pass', { findings: [open(true, change)] });
    assert.equal(r.work.args[1], '/acme:validate u');
    changes(r, 1);
  }
});

test('a finding this account reopened stays open until a verification closes it, whoever resolved its thread', () => {
  for (const by of ['reviewer', 'author', null]) {
    const left = ruled('reopened', { resolved: true, resolved_by: by });
    changes(auto('ok', { findings: [open(true, { after: { ...left, ...ruled('reopened', { at: DURING, resolved: true, resolved_by: by }) } })] }), 1, `during the run, ${by}`);
    const next = auto('ok', { findings: [open(false, { ...left, ...STILL })] });
    assert.equal(next.work.args[1], '/acme:verify u');
    changes(next, 1, `the next request, ${by}`);
    approved(auto('ok', { findings: [open(false, { ...left, ...FIXED })] }), `the next request finds it fixed, ${by}`);
  }
  // GitHub dates no resolution: this account's may be older than what someone else wrote.
  for (const [name, change] of Object.entries({ 'a colleague': { by: 'another' }, 'the PR author': { by: 'author', judged_verdict: 'closed' } })) {
    const left = ruled('reopened', { ...change, resolved: true, resolved_by: 'reviewer' });
    const next = auto('ok', { findings: [open(true, { ...left, ...STILL })] });
    assert.equal(next.work.args[1], '/acme:verify u', name);
    changes(next, 1, `reopened by ${name}`);
    approved(auto('ok', { findings: [open(true, { ...left, ...FIXED })] }), `reopened by ${name}, then verified`);
  }
  // One nobody touched since keeps its verdict and gets a review.
  const untouched = auto('pass', { findings: [open(false, ruled('reopened'))] });
  assert.equal(untouched.work.args[1], '/acme:validate u');
  changes(untouched, 1);
});

test('the PR author closing a finding this account reopened leaves it open for the next review', () => {
  const reopened = ruled('reopened', { resolved: true, resolved_by: 'reviewer' });
  const closed = (at) => ({ ...reopened, verdict: 'closed', verdict_reply: 10, replies: [...reopened.replies, { comment_id: 10, author: 'author', created_at: at }] });
  changes(auto('ok', { findings: [open(true, { after: closed(DURING) })] }), 1, 'during the run');
  approved(auto('pass', { findings: [open(false, closed('2020-01-02T00:00:00Z'))] }), 'the next review passes');
  changes(auto('findings', { findings: [open(false, closed('2020-01-02T00:00:00Z'))] }), 1, 'the next review finds more');
});

test('a verification answers from the PR when the runs issues cannot be listed', () => {
  const env = { RUNS_LIST: 'refused' };
  changes(auto('ok', { env, findings: [open(true, STILL)] }), 1, 'it reopened the finding');
  changes(auto('ok', { env, findings: [open(true, { after: { ...STILL.after, resolved: true, resolved_by: 'reviewer' } })] }), 1, 'and left its thread resolved');
  assert.equal(auto('ok', { env, findings: [open(true)] }).status, 4, 'it never ruled on the finding');
  assert.equal(auto('ok', { env, findings: [open(true, FIXED)] }).status, 4, 'nothing proves it finished');
});

test('the runner never touches a thread: one left open after its verdict only holds the next request', () => {
  const half = (change = {}) => ({ after: ruled('closed', { at: DURING, resolved: false, resolved_by: null, ...change }) });
  const second = open(true, { ...FIXED, thread_id: 't2' });
  const untouched = (r) => assert.doesNotMatch(r.read('gh.log'), /graphql/);
  const now = auto('ok', { findings: [open(true, { thread_id: 't9', ...half() }), second] });
  approved(now, 'closed by this verification');
  untouched(now);
  for (const [name, change] of Object.entries({
    'closed by an earlier one, then reopened by hand': half({ at: '2020-01-01T00:00:00Z' }),
    'closed by another member, then reopened by hand': half({ by: 'another' }),
  })) {
    const r = auto('ok', { findings: [open(true, { thread_id: 't9', ...change }), second] });
    changes(r, 1, name);
    untouched(r);
  }
  const colleague = { author: 'another', ...ruled('reopened', { by: 'another', at: DURING, resolved: true, resolved_by: 'another' }) };
  for (const [scene, more] of [['pass', []], ['ok', [second]]]) {
    approved(auto(scene, { findings: [open(false, { thread_id: 't9', ...colleague }), ...more] }), 'a colleague resolved the thread after reopening it');
  }
});

test('a finding of this account that the PR author closed waits for a review that passes', () => {
  const closed = (change = {}) => open(false, { ...ruled('closed', { by: 'author' }), ...change });
  const inBody = { thread_id: null, resolved: null, resolved_by: null };
  for (const change of [{}, inBody]) {
    const r = auto('pass', { findings: [closed(change)] });
    assert.equal(r.work.args[1], '/acme:validate u');
    approved(r);
    changes(auto('findings', { findings: [closed(change)] }), 1);
    changes(auto('pass', { findings: [closed({ ...change, author: 'another' })] }), 1);
    changes(auto('ok', { findings: [closed(change), open(true, { ...FIXED, thread_id: 't2' })] }), 1);
  }
  changes(auto('pass', { findings: [closed({ resolved: false, resolved_by: null })] }), 1, 'its thread reopened by hand');
  changes(auto('pass', { findings: [open(false, { after: ruled('closed', { by: 'author', at: DURING }) })] }), 1, 'closed while the review ran');
  changes(auto('pass', { findings: [open(false, { ...ruled('accepted', { by: 'author' }) })] }), 1, 'the plugin never raises an accepted one again');
});

test('a severe comment of a bot holds the approval until the bot or this account settles it', () => {
  const bot = (body, change = {}) => open(false, { author: 'helper[bot]', run: null, tag: null, body, ...change });
  for (const body of ['🟠 High: lost write', '**Critical** leak']) {
    changes(auto('pass', { findings: [bot(body)] }), 1, body);
    changes(auto('pass', { findings: [bot(body, { resolved: true, resolved_by: 'author' })] }), 1, body);
    for (const by of ['helper', 'reviewer']) approved(auto('pass', { findings: [bot(body, { resolved: true, resolved_by: by })] }), body);
  }
  approved(auto('pass', { findings: [bot('🟡 Medium: naming'), bot('Highly readable')] }));
});

test('findings kept on a ticket request changes while the pointer to them is open', () => {
  const pointer = { thread_id: 'p1', resolved: false };
  for (const [scene, opts] of [['pass', {}], ['pass', { marker: { ...SMALL, security: 'ticketed' } }], ['findings', { pointers: [{ ...pointer, from: 'run' }] }], ['ok', { findings: [open(true, FIXED)] }]]) {
    const r = auto(scene, { pointers: [pointer], ...opts });
    changes(r, 1, scene);
    assert.equal(r.post.body, 'Changes requested: the feedback kept on the ticket is still open.');
  }
  assert.equal(auto('pass', { pointers: [pointer], findings: [open(false)] }).post.body, 'Changes requested: 1 blocking finding is open, and so is the feedback kept on the ticket.');
  assert.equal(auto('ok', { pointers: [pointer], findings: [open(true, FIXED)], record: null }).status, 4, 'a verification that did not finish says nothing');
  approved(auto('pass', { pointers: [{ ...pointer, resolved: true }] }));
  approved(auto('ok', { pointers: [{ ...pointer, after: { resolved: true } }], findings: [open(true, FIXED)] }));
});

test('nothing is posted without a finished review of this head by this run', () => {
  const marker = (change) => ({ marker: { ...SMALL, ...change } });
  for (const [scene, opts] of [['ok', { state: '' }], ['ok'], ['manual'], ['blocked-comment'], ['findings'], ['findings', { findings: [posted('Preferential', { answered: true })] }], ['pass-moved'],
    ['pass-moved', { findings: [open(false)] }], ['pass', { state: 'APPROVED' }], ['pass', marker({ sha: 'b'.repeat(40) })], ['pass', marker({ run: '8-STAMP-reviewer' })],
    ['pass', marker({ run: '7-20200101000000-reviewer' })], ['pass', marker({ by_tag: undefined })], ['pass', marker({ by_tag: {} })]]) {
    const r = auto(scene, opts);
    assert.ok(r.work);
    assert.equal(r.status, 4, `${scene} ${JSON.stringify(opts)}`);
    assert.equal(r.post, '');
    assert.equal(r.outcome.review_url, null);
  }
});

test('a review that stopped before posting never answers from the findings open before it', () => {
  for (const findings of [[open(false)], [open(false, { author: 'helper[bot]', run: null, tag: null, body: 'High: wrong' })]]) {
    for (const [scene, opts] of [['ok', { state: '' }], ['manual'], ['blocked-comment'], ['findings', { marker: { ...SMALL, run: '7-20200101000000-reviewer' } }]]) {
      const r = auto(scene, { findings, ...opts });
      assert.equal(r.work.args[1], '/acme:validate u');
      assert.equal(r.status, 4, `${scene} ${JSON.stringify(opts)}`);
      assert.equal(r.post, '');
    }
    changes(auto('findings', { findings }), 1);
  }
  // Its marker can be missing: a finding it posted proves the run as well.
  changes(auto('manual', { findings: [posted('Must fix')] }), 1);
});

test('a verdict GitHub does not confirm is INCOMPLETE and asks for a manual check', () => {
  for (const findings of [[], [open(false)]]) {
    const r = auto('pass-unconfirmed', { findings });
    assert.equal(r.status, 4);
    assert.match(r.outcome.review_url, /^unknown/);
  }
});

test('a pass with gaps is approved, but never without correctness, with a running lens or an unsettled security finding', () => {
  const head = 'a'.repeat(40);
  const approve = (change = {}, { state = 'COMMENTED', skill = 'validate', number = '7', body = (text) => text } = {}) => {
    const text = passBody({ ...SMALL, ...change }).replaceAll('STAMP', '20261222143618').replaceAll('SHA', head);
    return passApproval({ state, body: body(text) }, { number, head, skill }) !== null;
  };
  const lenses = (change) => ({ lenses: { ...SMALL.lenses, ...change } });
  const tags = (change) => ({ by_tag: { ...SMALL.by_tag, ...change } });
  for (const change of [{}, { tier: 'full' }, { ...lenses({ linear: 'absent', correctness: 'ran' }), ...tags({ preferential: 1 }) },
    lenses({ linear: 'ambiguous' }), lenses({ linear: 'unreachable' }), lenses({ conventions: 'absent' }), lenses({ ecosystem: 'narrowed' }), lenses({ tests: 'ran' }), lenses({ adrs: undefined })]) assert.ok(approve(change), JSON.stringify(change));
  for (const change of [
    { security: 'ticketed' }, { security: 'pending' }, { security: undefined }, { sha: 'b'.repeat(40) }, { run: 'other' }, { lenses: undefined }, { by_tag: undefined },
    lenses({ correctness: 'absent' }), lenses({ correctness: 'pending' }), lenses({ correctness: undefined }), lenses({ adrs: 'pending' }), lenses({ tests: 'pending' }),
    lenses({ correctness: 'ambiguous' }), { kind: 'finding' },
    tags({ 'must-fix': 1 }), tags({ 'should-fix': 1 }), tags({ 'violates-conventions': 1 }),
  ]) assert.equal(approve(change), false, JSON.stringify(change));
  assert.equal(approve({}, { state: 'APPROVED' }), false);
  assert.equal(approve({}, { skill: 'verify' }), false);
  assert.equal(approve({}, { number: '8' }), false);
  assert.equal(approve({}, { body: (text) => text.split('\n')[0] }), false);
  assert.equal(approve({}, { body: (text) => `> ${text}` }), false);
});

test('auto verdict stays out of forks, own PRs, CI and dry runs', () => {
  const fork = workRun('fork', { config: AUTO });
  assert.equal(fork.status, 4);
  assert.equal(fork.outcome.command, undefined);
  assert.equal(fork.work, '');
  for (const [scene, opts] of [['own', {}], ['ok', { ci: true }], ['ok', { args: ['7', '--dry-run'] }],
    ['own', { findings: [{ ...open(true), author: 'another' }] }]]) {
    const r = workRun(scene, { config: AUTO, ...opts });
    assert.equal(r.status, 5);
    assert.equal(r.work, '');
  }
});

test('a work repo hands its review command to the caller and spawns no claude', () => {
  const r = workRun('ok', { findings: [{ ...open(true), verdict: 'closed' }, { ...open(true), run: null }] });
  assert.equal(r.status, 5);
  assert.deepEqual(r.outcome, { verdict: 'HANDOFF', findings: null, head: r.HEAD, review_url: null, skill: 'validate', command: '/acme:validate u' });
  assert.equal(r.work, '');
  assert.equal(r.read('claude.log'), '');
});

test('an open finding the author answered hands over verification', () => {
  const r = workRun('ok', { findings: [open(false), open(true)] });
  assert.equal(r.status, 5);
  assert.equal(r.outcome.command, '/acme:verify u');
  assert.equal(r.work, '');
});

test('interactive verification includes marked findings from other reviewers, unattended stays scoped', () => {
  const findings = [{ ...open(true), author: 'another' }];
  assert.equal(workRun('ok', { findings }).outcome.command, '/acme:verify u');
  assert.equal(workRun('ok', { findings, unattended: true }).outcome.command, '/acme:validate u');
});

test('CI verification requires the plugin to enforce the same account scope', () => {
  const findings = [open(true), { ...open(true), author: 'another' }];
  const r = workRun('ok', { findings, ci: true });
  assert.equal(r.status, 4);
  assert.equal(r.outcome.command, undefined);
  assert.equal(workRun('ok', { findings, ci: true, unattended: true }).outcome.command, '/acme:verify u');
});

test('a merged work PR has no command', () => {
  const r = workRun('merged');
  assert.equal(r.status, 4);
  assert.equal(r.outcome.command, undefined);
});

test('open findings nobody answered, or of unknown activity, hand a review over', () => {
  for (const acted of [false, null]) {
    const r = workRun('ok', { findings: [open(acted)] });
    assert.equal(r.status, 5);
    assert.equal(r.outcome.command, '/acme:validate u');
  }
});

test('a dry run hands a dry review over and never verifies', () => {
  const quiet = workRun('ok', { args: ['7', '--dry-run'] });
  assert.equal(quiet.status, 5);
  assert.equal(quiet.outcome.command, '/acme:validate u --dry-run');
  const answered = workRun('ok', { args: ['7', '--dry-run'], findings: [open(true)] });
  assert.equal(answered.outcome.command, '/acme:validate u --dry-run');
});

test('a work org without a work review setup keeps the built-in review', () => {
  const r = workRun('ok', { config: null, state: 'APPROVED' });
  assert.equal(r.work, '');
  assert.notEqual(r.read('claude.log'), '');
  assert.equal(r.outcome.verdict, 'CLEAN');
});

test('a timeout ends INCOMPLETE and cleans up', () => {
  const r = review('hang', '', ['7'], { PR_REVIEW_TIMEOUT_MS: '1500' });
  assert.equal(r.status, 4);
  assert.match(r.outcome.error, /interrupted or timed out/);
});

test('SIGTERM stops claude and cleans up', async () => {
  const f = fixture('hang', '');
  const child = spawn(process.execPath, [script, '7'], { cwd: f.clone, env: f.env, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  const closed = new Promise((resolve) => child.on('close', resolve));
  for (let i = 0; i < 200 && !f.read('claude.log'); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  child.kill('SIGTERM');
  assert.equal(await closed, 4);
  assert.equal(JSON.parse(out).verdict, 'INCOMPLETE');
  f.cleaned();
});

test('bad arguments exit 2 without any call', () => {
  for (const args of [[], ['x'], ['7', '--approve'], ['7', 'org'], ['7', '--effort', 'huge'], ['7', '--model'], ['https://github.com/a/b/pull/7', 'c/d']]) {
    const child = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { PATH: '/nonexistent' } });
    assert.equal(child.status, 2, args.join(' '));
    assert.match(child.stderr, /^usage:/);
  }
});

test('both /code-review formats are read, anything else is not', () => {
  const text = '2 findings (1 important, 1 nit)\n\n1. 🔴 Important `a/b.rs:12`: First.\nMore on it.\n\n2. 🟡 Nit `c.rs:3-5`: Second.';
  assert.deepEqual(parseFindings(text), [
    { file: 'a/b.rs', line: 12, severity: 'important', text: 'First.\nMore on it.' },
    { file: 'c.rs', line: 3, severity: 'nit', text: 'Second.' },
  ]);
  assert.deepEqual(parseFindings(json([finding(1)]))[0], { file: 'lib.js', line: 1, severity: 'important', text: 'Wrong default', scenario: 'empty input' });
  assert.deepEqual(parseFindings('[]'), []);
  assert.deepEqual(parseFindings('No findings.'), []);
  for (const bad of ['', 'All good', text.replace('2 findings', '3 findings'), '```json\n[{"file":1}]\n```', '```json\n{\n```']) assert.equal(parseFindings(bad), null, bad);
});

test('only new-side diff lines take an inline comment, and @names notify nobody', () => {
  const diff = 'diff --git a/a b.js b/a b.js\n--- a/a b.js\t\n+++ b/a b.js\t\n@@ -1,2 +4,2 @@\n x\n++++ b/fake\n@@ -9 +9,0 @@\n-y\ndiff --git a/gone b/gone\n--- a/gone\n+++ /dev/null\n@@ -1 +0,0 @@\n-z';
  assert.deepEqual([...commentable(diff)], ['a b.js:4', 'a b.js:5']);
  const { body, comments } = reviewPayload([{ file: 'a b.js', line: 4, severity: 'nit', text: 'ask @someone' }], 'a'.repeat(40), commentable(diff));
  assert.equal(body, 'Reviewed `aaaaaaa`: 1 preferential posted.');
  assert.equal(comments[0].body, '**Preferential**: ask @​someone');
});
