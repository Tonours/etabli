import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commentable, parseFindings, reviewPayload } from '../skills/shared/pr-council-review/run.mjs';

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
  const own = process.env.WORK_STATE ? [{ user: { login: 'reviewer' }, state: process.env.WORK_STATE, submitted_at: at, html_url: 'https://example.test/work' }] : [];
  console.log(JSON.stringify([[{ user: { login: 'reviewer' }, state: 'APPROVED', submitted_at: '2020-01-01T00:00:00Z', html_url: 'old' }, ...own]]));
}
else if (args[0] === 'pr') {
  const again = fs.existsSync(FIX + '/claude.log');
  console.log(JSON.stringify({ state: again && SCENE === 'closed' ? 'MERGED' : 'OPEN', baseRefName: 'main', baseRefOid: BASE,
    headRefOid: SCENE === 'stale' || (again && SCENE === 'moved') ? BASE : HEAD, title: 'Purpose', body: 'Why it matters', url: 'u', isCrossRepository: SCENE === 'fork', author: { login: SCENE === 'own' ? 'reviewer' : 'author' } }));
} else if (SCENE === 'refused') { console.error('HTTP 422'); process.exit(1); }
else { fs.writeFileSync(FIX + '/post.json', fs.readFileSync(0)); console.log('{"html_url":"https://example.test/review"}'); }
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
  const { ACME_AUTO = null, ACME_NO_EXEC = null, GITHUB_ACTIONS = null } = process.env;
  fs.writeFileSync(FIX + '/work.log', JSON.stringify({ args: argv, cwd: process.cwd(), ACME_AUTO, ACME_NO_EXEC, GITHUB_ACTIONS }));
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

function workRun(scene, { findings = [], state = '', args = ['7'], config = WORK } = {}) {
  const f = fixture(scene, json([]));
  writeFileSync(f.env.ETABLI_WORK_ORGS_FILE, '# work\nOrg\n');
  if (config) writeFileSync(f.env.PR_REVIEW_WORK_CONFIG, JSON.stringify(config));
  const plugin = join(f.env.FIX, 'plugin', 'scripts');
  mkdirSync(join(plugin, 'lib'), { recursive: true });
  writeFileSync(join(plugin, 'finding-set.mjs'), 'console.log(process.env.FINDING_SET);\n');
  writeFileSync(join(plugin, 'lib', 'index.mjs'), 'export const isOpen = (f) => f.open;\n');
  const env = { ...f.env, FINDING_SET: JSON.stringify({ findings }), WORK_STATE: state, GITHUB_ACTIONS: 'true' };
  const child = spawnSync(process.execPath, [script, ...args], { cwd: f.clone, env, encoding: 'utf8' });
  return { ...f, status: child.status, outcome: JSON.parse(child.stdout.trim().split('\n').at(-1) || 'null'),
    work: f.read('work.log') && JSON.parse(f.read('work.log')) };
}

const open = (acted) => ({ author: 'Reviewer', run: 'r1', open: true, acted_since_last_word: acted });

test('a work repo goes to its review plugin, unattended, and its approval reads CLEAN', () => {
  const r = workRun('ok', { state: 'APPROVED', findings: [{ ...open(true), open: false }, { ...open(true), run: null }] });
  assert.equal(r.status, 0);
  assert.deepEqual(r.outcome, { verdict: 'CLEAN', findings: null, head: r.HEAD, review_url: 'https://example.test/work', skill: 'validate', cost_usd: 0.3, report: 'approved after the run' });
  assert.deepEqual(r.work.args, ['-p', '/acme:validate u', '--effort', 'medium', '--output-format', 'json', '--permission-mode', 'bypassPermissions']);
  assert.equal(realpathSync(r.work.cwd), realpathSync(r.clone));
  assert.equal(r.work.ACME_AUTO, '1');
  assert.equal(r.work.GITHUB_ACTIONS, null);
  assert.equal(r.read('claude.log'), '');
});

test('an open finding the author answered goes to verification', () => {
  const r = workRun('ok', { state: 'CHANGES_REQUESTED', findings: [open(false), open(true)] });
  assert.equal(r.status, 1);
  assert.equal(r.outcome.verdict, 'FINDINGS');
  assert.equal(r.work.args[1], '/acme:verify u');
});

test('open findings nobody answered run nothing', () => {
  const r = workRun('ok', { findings: [open(false)] });
  assert.equal(r.status, 4);
  assert.match(r.outcome.error, /1 open finding\(s\) wait for the author/);
  assert.equal(r.work, '');
});

test('a fork PR gets the fork environment, no bypass, and a comment reads COMMENTED', () => {
  const r = workRun('fork', { state: 'COMMENTED' });
  assert.equal(r.status, 3);
  assert.deepEqual([r.work.ACME_AUTO, r.work.ACME_NO_EXEC], [null, '1']);
  assert.deepEqual(r.work.args.slice(-4), ['--permission-mode', 'auto', '--permission-prompts', 'none']);
});

test('a work run that posts nothing is INCOMPLETE, and a dry run never verifies', () => {
  const quiet = workRun('ok', { args: ['7', '--dry-run'] });
  assert.equal(quiet.status, 4);
  assert.equal(quiet.work.args[1], '/acme:validate u --dry-run');
  assert.match(quiet.outcome.error, /dry run/);
  const verify = workRun('ok', { args: ['7', '--dry-run'], findings: [open(true)] });
  assert.match(verify.outcome.error, /nothing run on --dry-run/);
  assert.equal(verify.work, '');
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
