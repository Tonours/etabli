import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/shared/pr/attach-url.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'pr-attach-url-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const MIB = 1024 * 1024;
const REPO = 'o/r';
const URL_OUT = 'https://github.com/user-attachments/assets/123';
const FAKE_GH = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
const { GH_LOG, GH_MODE } = process.env;
appendFileSync(GH_LOG, JSON.stringify(args) + '\\n');
if (!args.includes('POST')) console.log(JSON.stringify({ id: 42, push: GH_MODE !== 'no-push' }));
else if (GH_MODE === 'upload-fail') { console.error('gh: HTTP 422'); process.exit(1); }
else console.log(GH_MODE === 'upload-empty' ? '' : '${URL_OUT}');
`;

function fixture(mode = 'ok') {
  const dir = mkdtempSync(join(root, 'case-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/gh'), FAKE_GH);
  chmodSync(join(dir, 'bin/gh'), 0o755);
  const log = join(dir, 'gh.log');
  const env = { ...process.env, GH_LOG: log, GH_MODE: mode, PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
  return {
    dir,
    file(name, size = 4) {
      writeFileSync(join(dir, name), '');
      truncateSync(join(dir, name), size);
      return join(dir, name);
    },
    run: (args, extra = {}) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: dir, env: { ...env, ...extra } }),
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)) : []),
  };
}

const uploadQuery = (f) => new URL(f.calls()[1].find((arg) => arg.startsWith('https://'))).searchParams;

function assertRefused(f, args, label) {
  const child = f.run(args);
  assert.equal(child.status, 2, label);
  assert.equal(child.stdout, '', label);
  assert.deepEqual(f.calls(), [], label);
}

test('uploads against the given repository and prints only the URL', () => {
  const f = fixture();
  f.file('before & after #1.PNG');
  const child = f.run(['./before & after #1.PNG', REPO]);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, `${URL_OUT}\n`);
  const [lookup, post] = f.calls();
  assert.ok(lookup.includes('repos/o/r'));
  assert.deepEqual(Object.fromEntries(uploadQuery(f)), { name: 'before & after #1.PNG', content_type: 'image/png', repository_id: '42' });
  assert.match(post[post.indexOf('--input') + 1], /^\/.*\/before & after #1\.PNG$/);
  assert.equal(post[post.indexOf('--jq') + 1], '.url');
});

test('sends the content type of every supported extension', () => {
  const types = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
  for (const [ext, type] of Object.entries(types)) {
    const f = fixture();
    assert.equal(f.run([f.file(`shot.${ext}`), REPO]).status, 0, ext);
    assert.equal(uploadQuery(f).get('content_type'), type);
  }
});

test('refuses a bad file before any gh call', () => {
  const f = fixture();
  mkdirSync(join(f.dir, 'dir.png'));
  symlinkSync(f.file('secret'), join(f.dir, 'link.png'));
  assertRefused(f, [join(f.dir, 'missing.png'), REPO], 'missing');
  assertRefused(f, [join(f.dir, 'dir.png'), REPO], 'directory');
  assertRefused(f, [join(f.dir, 'link.png'), REPO], 'symlink');
  assertRefused(f, [f.file('empty.png', 0), REPO], 'empty');
  assertRefused(f, [f.file('doc.pdf'), REPO], 'pdf');
  assertRefused(f, [f.file('noextension'), REPO], 'no extension');
});

test('size limits are inclusive', () => {
  for (const [name, limit] of [['big.png', 10 * MIB], ['big.mp4', 100 * MIB]]) {
    const f = fixture();
    assertRefused(f, [f.file(name, limit + 1), REPO], name);
    assert.equal(f.run([f.file(name, limit), REPO]).status, 0, name);
  }
});

test('refuses bad arguments and prints help', () => {
  const f = fixture();
  const file = f.file('a.png');
  for (const args of [[], [file], [file, REPO, 'x'], ['', REPO], ['-x.png', REPO], [file, 'bad'], [file, '-o/r'], [file, 'o/r?x=1'], ['--help', REPO]]) {
    assertRefused(f, args, args.join(' '));
  }
  const help = f.run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^usage: /);
});

test('uploads nothing without write access', () => {
  const f = fixture('no-push');
  const child = f.run([f.file('a.png'), REPO]);
  assert.equal(child.status, 1);
  assert.match(child.stderr, /write access to o\/r is required/);
  assert.equal(f.calls().length, 1);
});

test('names the cause when gh fails, without a URL or a stack trace', () => {
  const cases = [['upload-fail', {}, /gh: HTTP 422\nattach-url: gh failed/], ['upload-empty', {}, /no attachment URL/], ['ok', { PATH: '/nonexistent' }, /gh is not installed/]];
  for (const [mode, env, cause] of cases) {
    const f = fixture(mode);
    const child = f.run([f.file('a.png'), REPO], env);
    assert.equal(child.status, 1, mode);
    assert.equal(child.stdout, '');
    assert.match(child.stderr, cause);
    assert.doesNotMatch(child.stderr, /^\s+at /m);
  }
});
