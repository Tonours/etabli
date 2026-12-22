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
  if (own.length && SCENE === 'pass-twice') own.push({ ...own[0], id: 43, body: body.replaceAll('-reviewer', '-Reviewer') });
  if (own.length && SCENE === 'pass-beside') own.push({ ...own[0], id: 43, body: 'LGTM', html_url: 'https://example.test/other' });
  console.log(JSON.stringify([[{ user: { login: 'reviewer' }, state: 'APPROVED', submitted_at: '2020-01-01T00:00:00Z', html_url: 'old' }, ...own]]));
}
else if (args[0] === 'pr') {
  const again = fs.existsSync(FIX + '/claude.log') || (SCENE === 'pass-moved' && fs.existsSync(FIX + '/work.log'));
  console.log(JSON.stringify({ state: SCENE === 'merged' || (again && SCENE === 'closed') ? 'MERGED' : 'OPEN', baseRefName: 'main', baseRefOid: BASE,
    headRefOid: SCENE === 'stale' || (again && (SCENE === 'moved' || SCENE === 'pass-moved')) ? BASE : HEAD, title: 'Purpose', body: 'Why it matters', url: 'u', isCrossRepository: SCENE === 'fork', author: { login: SCENE === 'own' ? 'reviewer' : 'author' } }));
} else if (SCENE === 'refused') { console.error('HTTP 422'); process.exit(1); }
else { fs.writeFileSync(FIX + '/post.json', fs.readFileSync(0)); console.log(JSON.stringify({ html_url: 'https://example.test/review', state: SCENE === 'pass-unconfirmed' ? 'PENDING' : 'APPROVED' })); }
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
  console.log(JSON.stringify({ subtype: 'success', is_error: false, result: 'approved after the run\\nmore', total_cost_usd: 0.3 }));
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
  assert.doesNotMatch(readFileSync(script, 'utf8'), /REQUEST_CHANGES/);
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

const WORK = { plugin: 'acme', review: 'validate', verify: 'verify', env: { ACME_AUTO: '1' }, fork_env: { ACME_NO_EXEC: '1' } };

function workRun(scene, { fleet = false, findings = [], state = '', unattended = false, ci = false, reviewed = 0, marker, args = ['7'], config = WORK } = {}) {
  const f = fixture(scene, json([]));
  writeFileSync(f.env.ETABLI_WORK_ORGS_FILE, '# work\nOrg\n');
  if (config) writeFileSync(f.env.PR_REVIEW_WORK_CONFIG, JSON.stringify(config));
  const plugin = join(f.env.FIX, 'plugin', 'scripts');
  mkdirSync(join(plugin, 'lib'), { recursive: true });
  // Findings with 'from' appear on the PR at that read or once the review ran; STAMP follows the run.
  writeFileSync(join(plugin, 'finding-set.mjs'), `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const { FIX, FINDING_SET } = process.env;
appendFileSync(FIX + '/set.log', 'x');
const read = readFileSync(FIX + '/set.log', 'utf8').length;
const ran = existsSync(FIX + '/work.log');
const stamp = ran ? readFileSync(FIX + '/stamp', 'utf8') : '';
const set = JSON.parse(FINDING_SET.replaceAll('STAMP', stamp).replaceAll('SHA', '${f.HEAD}'));
set.findings = set.findings.filter(({ from }) => !from || (from === 'run' ? ran : read >= from));
console.log(JSON.stringify(set));
`);
  writeFileSync(join(plugin, 'reviewed-at-sha.mjs'), `process.exit(process.argv.slice(2).join(' ') === '--repo org/repo --pr 7 --sha ${f.HEAD}' ? ${reviewed} : 9);\n`);
  writeFileSync(join(plugin, 'lib', 'index.mjs'), 'export const isOpen = (f) => f.open;\n');
  const env = { ...f.env, FINDING_SET: JSON.stringify({ findings }), WORK_STATE: state, PASS_BODY: scene === 'findings' ? 'Spec: read.' : passBody(marker), GITHUB_ACTIONS: ci ? 'true' : '', ACME_UNATTENDED: unattended ? '1' : '' };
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

const open = (acted) => ({ author: 'Reviewer', run: 'r1', open: true, acted_since_last_word: acted });

const AUTO = { ...WORK, env: { ACME_UNATTENDED: '1', ACME_AUTO_VERDICT: '1' } };

test('Fleet requires the requested head and never replays a saved payload', () => {
  const r = workRun('ok', { fleet: true, config: AUTO, state: 'APPROVED' });
  assert.equal(r.status, 0);
  assert.equal(r.work.args[1], '/acme:validate u');
  const v = workRun('ok', { fleet: true, config: AUTO, state: 'CHANGES_REQUESTED', findings: [open(true)] });
  assert.equal(v.status, 1);
  assert.equal(v.work.args[1], '/acme:verify u');
  for (const opts of [{ fleet: 'stale' }, { fleet: 'legacy' }, { fleet: true, config: null }]) {
    const stopped = workRun('ok', { config: AUTO, ...opts });
    assert.equal(stopped.status, 4);
    assert.equal(stopped.work, '');
    assert.equal(stopped.read('post.json'), '');
  }
});

test('native auto verdict posts through the plugin and checks GitHub for the exact head', () => {
  const r = workRun('ok', { config: AUTO, state: 'APPROVED' });
  assert.equal(r.status, 0);
  assert.equal(r.work.ETABLI_REVIEW_HEAD, r.HEAD);
  assert.equal(r.work.ACME_AUTO_VERDICT, '1');
  assert.equal(r.work.ACME_UNATTENDED, '1');
  assert.equal(r.work.args[1], '/acme:validate u');
  assert.equal(r.work.args.includes('bypassPermissions'), false);
  assert.equal(r.outcome.review_url, 'https://example.test/work');
  assert.equal(r.read('post.json'), '');
  const v = workRun('ok', { config: AUTO, findings: [open(true)], state: 'CHANGES_REQUESTED' });
  assert.equal(v.work.args[1], '/acme:verify u');
  assert.equal(v.status, 1);
});

const SMALL = { tier: 'small', security: 'clean', by_tag: { 'must-fix': 0, 'should-fix': 0, preferential: 0, 'violates-conventions': 0, 'code-style': 0 },
  lenses: { linear: 'ran', conventions: 'ran', adrs: 'ran', ecosystem: 'ran', correctness: 'inline', maintainability: 'inline' } };

function passBody(marker = SMALL) {
  const run = '7-STAMP-reviewer';
  return `Passed /validate run ${run}: nothing blocking posted, 0 preferential or code style, 0 suppressed below \`all\`. Small tier: correctness was read inline.\n<!-- acme:v1 ${JSON.stringify({ kind: 'run', run, sha: 'SHA', ...marker })} -->`;
}

// What the plugin leaves for a finding: a marked comment, and no run marker in the review.
const posted = (tag, change = {}) => ({ author: 'Reviewer', run: '7-STAMP-reviewer', sha: 'SHA', tag, open: true, from: 'run', ...change });

test('a requested review runs again on a head already reviewed', () => {
  for (const reviewed of [1, 4]) {
    const r = workRun('ok', { fleet: true, config: AUTO, state: 'APPROVED', reviewed });
    assert.equal(r.status, 0);
    assert.equal(r.work.args[1], '/acme:validate u --force');
  }
  // The plugin stops on a record it cannot read, forced or not.
  const unreadable = workRun('ok', { fleet: true, config: AUTO, reviewed: 2 });
  assert.equal(unreadable.work.args[1], '/acme:validate u --force');
  assert.equal(unreadable.outcome.verdict, 'INCOMPLETE');
  assert.equal(workRun('ok', { reviewed: 4 }).outcome.command, '/acme:validate u --force');
  assert.equal(workRun('ok', { reviewed: 4, args: ['7', '--dry-run'] }).outcome.command, '/acme:validate u --dry-run --force');
  assert.equal(workRun('ok', { reviewed: 4, findings: [open(true)] }).outcome.command, '/acme:verify u');
});

test('a requested review runs past open findings and never approves over them', () => {
  const other = { ...open(true), author: 'another' };
  const cases = [[open(false)], [open(null)], [other], [open(true), other]].flatMap((findings) => [false, true].map((unattended) => [findings, unattended]));
  for (const [findings, unattended] of cases) {
    const r = workRun('pass', { fleet: true, config: AUTO, state: 'COMMENTED', findings, unattended, reviewed: 1 });
    assert.equal(r.status, 6, JSON.stringify(findings));
    assert.equal(r.work.args[1], '/acme:validate u --force');
    assert.equal(r.work.ACME_UNATTENDED, '1');
    assert.equal(r.work.ACME_AUTO_VERDICT, '0');
    assert.equal(r.outcome.verdict, 'WAITING');
    assert.equal(r.outcome.findings, findings.length);
    assert.equal(r.outcome.review_url, 'https://example.test/work');
    assert.equal(r.read('post.json'), '');
  }
});

test('a review past open findings reports the new ones, and nothing without its own run on the head', () => {
  const past = (scene, added = [], opts) => workRun(scene, { fleet: true, config: AUTO, state: 'COMMENTED', findings: [open(false), ...added], ...opts });
  for (const tag of ['Must fix', 'Should fix', 'Violates conventions']) {
    const found = past('findings', [posted('Preferential'), posted(tag)]);
    assert.equal(found.status, 1, tag);
    assert.equal(found.outcome.verdict, 'FINDINGS');
    assert.equal(found.outcome.review_url, 'https://example.test/work');
  }
  const nit = past('pass', [posted('Preferential')]);
  assert.equal(nit.outcome.verdict, 'WAITING');
  assert.equal(nit.outcome.findings, 1);
  assert.equal(past('pass-beside').outcome.review_url, 'https://example.test/work');
  for (const [scene, added, opts] of [['ok', [], { state: '' }], ['manual'], ['blocked-comment'], ['findings'], ['findings', [posted('Preferential')]],
    ['findings', [posted('Must fix', { author: 'another' })]], ['findings', [posted('Must fix', { sha: 'b'.repeat(40) })]],
    ['findings', [posted('Must fix', { run: '8-STAMP-reviewer' })]], ['findings', [posted('Must fix', { run: '7-20200101000000-reviewer' })]],
    ['pass', [posted('Must fix', { run: '7-STAMP-reviewer', sha: 'b'.repeat(40) })], { marker: { ...SMALL, sha: 'b'.repeat(40) } }],
    ['pass', [], { marker: { ...SMALL, run: '8-STAMP-reviewer' } }], ['pass', [], { marker: { ...SMALL, run: '7-20200101000000-reviewer' } }],
    ['pass', [], { marker: { ...SMALL, by_tag: undefined } }], ['pass', [], { marker: { ...SMALL, by_tag: {} } }], ['pass-twice'], ['pass-moved']]) {
    const r = past(scene, added, opts);
    assert.ok(r.work);
    assert.equal(r.status, 4, `${scene} ${JSON.stringify(added)}`);
  }
});

test('a finding posted while the review starts or runs is never approved over', () => {
  const late = (from, scene, state) => workRun(scene, { fleet: true, config: AUTO, state, reviewed: 1, findings: [{ ...open(false), author: 'another', from }] });
  const starting = late(2, 'pass', 'COMMENTED');
  assert.equal(starting.work.ACME_AUTO_VERDICT, '0');
  assert.equal(starting.outcome.verdict, 'WAITING');
  assert.equal(starting.read('post.json'), '');
  const running = late('run', 'pass', 'COMMENTED');
  assert.equal(running.work.ACME_AUTO_VERDICT, '1');
  assert.equal(running.outcome.verdict, 'WAITING');
  assert.equal(running.read('post.json'), '');
});

test('a blocking finding from another session of the same account is never approved over', () => {
  const beside = { ...posted('Must fix'), run: '7-STAMP-Reviewer' };
  for (const [scene, state] of [['pass', 'COMMENTED'], ['ok', 'APPROVED']]) {
    for (const finding of [beside, posted('Must fix')]) {
      const r = workRun(scene, { fleet: true, config: AUTO, state, reviewed: 1, findings: [{ ...finding, author: 'Reviewer' }] });
      assert.equal(r.outcome.verdict, 'INCOMPLETE', `${scene} ${finding.run}`);
      assert.equal(r.read('post.json'), '');
    }
    const nit = workRun(scene, { fleet: true, config: AUTO, state, reviewed: 1, findings: [posted('Preferential')] });
    assert.equal(nit.outcome.verdict, 'CLEAN', scene);
  }
});

test('a blocking finding written by hand holds the approval, another remark does not', () => {
  const byHand = (tag, from, resolved = false) => workRun('pass', { fleet: true, config: AUTO, state: 'COMMENTED', reviewed: 1, findings: [{ author: 'person', run: null, tag, open: true, from, resolved }] });
  for (const from of [undefined, 'run']) {
    const held = byHand('Must fix', from);
    assert.equal(held.work.args[1], '/acme:validate u --force');
    assert.equal(held.work.ACME_AUTO_VERDICT, from ? '1' : '0');
    assert.equal(held.outcome.verdict, 'WAITING');
    assert.equal(held.outcome.findings, 1);
    assert.equal(held.read('post.json'), '');
  }
  assert.equal(byHand(null).outcome.verdict, 'CLEAN');
  assert.equal(byHand('Must fix', undefined, true).outcome.verdict, 'CLEAN');
  const answered = workRun('ok', { fleet: true, config: AUTO, state: 'CHANGES_REQUESTED', findings: [open(true), { author: 'person', run: null, tag: 'Must fix', open: true, resolved: false }] });
  assert.equal(answered.work.args[1], '/acme:verify u');
});

test('a blocking thread reopened after the plugin closed it holds the approval', () => {
  const closed = (change) => ({ author: 'another', run: 'r1', tag: 'Must fix', open: false, resolved: false, ...change });
  const pass = (finding) => workRun('pass', { fleet: true, config: AUTO, state: 'COMMENTED', reviewed: 1, findings: [finding] });
  const reopened = pass(closed());
  assert.equal(reopened.work.ACME_AUTO_VERDICT, '0');
  assert.equal(reopened.outcome.verdict, 'WAITING');
  assert.equal(reopened.read('post.json'), '');
  assert.equal(pass(closed({ resolved: true })).outcome.verdict, 'CLEAN');
  assert.equal(pass(closed({ tag: 'Preferential' })).outcome.verdict, 'CLEAN');
  const answered = workRun('ok', { fleet: true, config: AUTO, state: 'CHANGES_REQUESTED', findings: [open(true), closed()] });
  assert.equal(answered.work.args[1], '/acme:verify u');
  assert.equal(workRun('ok', { args: ['7', '--dry-run'], findings: [closed({ resolved: null, open: true })] }).outcome.findings, 1);
});

test('a pass withheld on a small tier is approved by the runner on the same head', () => {
  const r = workRun('pass', { fleet: true, config: AUTO, state: 'COMMENTED' });
  assert.equal(r.status, 0);
  assert.equal(r.outcome.verdict, 'CLEAN');
  assert.equal(r.outcome.review_url, 'https://example.test/review');
  const post = JSON.parse(r.read('post.json'));
  assert.equal(post.event, 'APPROVE');
  assert.equal(post.commit_id, r.HEAD);
  assert.match(post.body, /^Approved after \/validate run 7-\d{14}-reviewer: nothing blocking posted, 0 preferential[^\n]*$/);
});

test('a pass is not approved once the PR moved, and an unconfirmed approval is INCOMPLETE', () => {
  const moved = workRun('pass-moved', { config: AUTO, state: 'COMMENTED' });
  assert.equal(moved.status, 4);
  assert.equal(moved.read('post.json'), '');
  const unconfirmed = workRun('pass-unconfirmed', { config: AUTO, state: 'COMMENTED' });
  assert.equal(unconfirmed.status, 4);
  assert.match(unconfirmed.outcome.review_url, /^unknown/);
});

test('only an inline small tier or a missing ticket is accepted on a pass', () => {
  const head = 'a'.repeat(40);
  const approve = (change = {}, { state = 'COMMENTED', skill = 'validate', number = '7', body = (text) => text } = {}) => {
    const text = passBody({ ...SMALL, ...change }).replaceAll('STAMP', '20261222143618').replaceAll('SHA', head);
    return passApproval({ state, body: body(text) }, { number, head, skill }) !== null;
  };
  const lenses = (change) => ({ lenses: { ...SMALL.lenses, ...change } });
  const tags = (change) => ({ by_tag: { ...SMALL.by_tag, ...change } });
  assert.ok(approve());
  assert.ok(approve({ tier: 'full', ...lenses({ linear: 'absent', correctness: 'ran', tests: 'ran' }), ...tags({ preferential: 1 }) }));
  for (const change of [
    { tier: 'full' }, { security: 'ticketed' }, { security: 'pending' }, { security: undefined }, { sha: 'b'.repeat(40) }, { run: 'other' }, { lenses: undefined }, { by_tag: undefined },
    lenses({ linear: 'ambiguous' }), lenses({ linear: 'unreachable' }), lenses({ conventions: 'absent' }), lenses({ ecosystem: 'narrowed' }), lenses({ correctness: 'pending' }),
    tags({ 'must-fix': 1 }), tags({ 'should-fix': 1 }), tags({ 'violates-conventions': 1 }),
  ]) assert.equal(approve(change), false, JSON.stringify(change));
  assert.equal(approve({}, { state: 'APPROVED' }), false);
  assert.equal(approve({}, { skill: 'verify' }), false);
  assert.equal(approve({}, { number: '8' }), false);
  assert.equal(approve({}, { body: (text) => text.split('\n')[0] }), false);
  assert.equal(approve({}, { body: (text) => `> ${text}` }), false);
});

test('native auto verdict never claims an old, missing, comment-only or mismatched approval', () => {
  for (const [scene, state] of [['ok', ''], ['ok', 'COMMENTED'], ['wrong-head', 'APPROVED'], ['manual', 'APPROVED'], ['blocked-comment', 'COMMENTED']]) {
    const r = workRun(scene, { config: AUTO, state });
    assert.ok(r.work);
    assert.equal(r.status, 4);
    assert.equal(r.outcome.command, undefined);
  }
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
  const r = workRun('ok', { findings: [{ ...open(true), open: false }, { ...open(true), run: null }] });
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
    assert.equal(r.outcome.findings, 1);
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
