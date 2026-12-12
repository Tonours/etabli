import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';

export const hash = data => createHash('sha256').update(data).digest('hex');
export const oid = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const engine = hash(['context.mjs', 'readers.mjs', 'council.mjs', 'run.sh']
  .map(name => hash(readFileSync(new URL(name, import.meta.url)))).join(':'));

export function command(bin, args, input) {
  return execFileSync(bin, args, {
    encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], input, timeout: 60000,
    maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
}

export function git(...args) {
  return command('git', ['--no-replace-objects', '--literal-pathspecs', ...args]);
}

function diff(base, head, ...args) {
  return git('diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none',
    '--no-color', '--no-renames', '--no-relative', ...args, base, head, '--');
}

export function files(base, head) {
  const paths = diff(base, head, '--name-only', '-z').split('\0').slice(0, -1);
  if (!paths.length || paths.length > 80 || paths.some(p => /[\x00-\x1f\uFFFD]/.test(p)))
    throw Error('Empty, unsupported or oversized path inventory');
  return paths;
}

export function incrementalBase(file, target, paths) {
  if (!file) return target.base;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > 16384)
      return target.base;
    const prev = JSON.parse(readFileSync(file, 'utf8'));
    if (prev.version !== 2 || prev.verdict !== 'GO' || prev.mode !== 'full' || !oid(prev.head)
        || ['repo', 'number', 'base', 'tip', 'context', 'engine'].some(k => prev[k] !== target[k])
        || prev.head === target.head) return target.base;
    git('merge-base', '--is-ancestor', prev.head, target.head);
    if (JSON.stringify(files(target.base, prev.head)) !== JSON.stringify(paths)) return target.base;
    const delta = diff(prev.head, target.head, '--raw', '--no-abbrev');
    if (!/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M\tdocs\/[^\n]+\.md\n$/.test(delta)) return target.base;
    const [add, del] = diff(prev.head, target.head, '--numstat').split('\t');
    if (Number(add) + Number(del) <= 40) return prev.head;
  } catch {
    // A missing receipt or unreachable ancestor always falls back to the full change.
  }
  return target.base;
}

function patchFor(path, base, head, radius = 6) {
  const patch = git('-c', 'diff.suppressBlankEmpty=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color',
    '--ignore-submodules=none', '--no-relative', '--unified=' + radius, base, head, '--', path);
  if (!patch || /^Binary files |^GIT binary patch|^(?:(?:new|deleted) file|old|new) mode 160000|^index .* 160000$/m.test(patch)
      || patch.includes('\uFFFD')) throw Error('Unreadable or non-text change');
  return annotate(path, patch);
}

export function annotate(path, patch) {
  const anchors = new Set();
  let n = 0, old = 0, active = false;
  const lines = [];
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (header) {
      [, old, n] = header.map(Number);
      active = true;
    } else if (active && row.startsWith('+')) {
      anchors.add('R' + n);
      lines.push('R' + n++ + ' ' + row);
      continue;
    } else if (active && row.startsWith('-')) {
      anchors.add('L' + old);
      lines.push('L' + old++ + ' ' + row);
      continue;
    } else if (active && row.startsWith(' ')) {
      old++;
      lines.push(' ' + n++ + row);
      continue;
    }
    lines.push(row);
  }
  return { path, patch: lines.join('\n'), anchors: [...anchors] };
}

const sourcePaths = ['ts', 'tsx', 'js', 'mjs', 'jsx', 'rs', 'py', 'go', 'rb', 'sh', 'java'].map(ext => '*.' + ext);

// Lexical references are navigation hints. Dynamic calls and aliases can be absent.
function references(changes, head) {
  const symbols = new Set();
  for (const { patch } of changes) {
    for (const row of patch.split('\n')) {
      const match = /^(?:[LR]\d+ [+-]|@@ .*? @@ )\s*(?:(?:export|pub|async|private|public|static|default)\s+)*(?:(?:function|fn|class|const|def|interface|type)\s+([A-Za-z_]\w{3,})|([A-Za-z_]\w{3,})\s*\()/.exec(row);
      if (match && !/^(?:test|expect|describe|require|return|catch|while|assert|import|beforeEach)$/.test(match[1] || match[2]))
        symbols.add(match[1] || match[2]);
    }
  }
  const names = [...symbols].slice(0, 20);
  const limits = symbols.size > names.length ? ['symbols'] : [];
  let rows = [], state = names.length ? 'sampled' : 'no-symbol';
  if (names.length) {
    try {
      const hits = command('git', ['--no-replace-objects', 'grep', '-I', '-n', '-w', '-F', '-m', '6',
        ...names.flatMap(name => ['-e', name]), head, '--',
        ...sourcePaths]);
      const visible = new Set();
      for (const { path, patch } of changes) {
        for (const match of patch.matchAll(/^[ R](\d+) /gm)) visible.add(path + ':' + match[1]);
      }
      rows = hits.trimEnd().split('\n').map(s => s.slice(head.length + 1))
        .filter(s => !visible.has(s.match(/^(.+?:\d+):/)?.[1]) && !/(^|\/)(?:\.env|.*\.pem|.*\.key|credentials\.json)(:|\.)/i.test(s))
        .sort((a, b) => Number(/test|spec/i.test(b)) - Number(/test|spec/i.test(a)))
        .slice(0, 49);
      if (rows.length > 48 || rows.some(s => s.length > 260)) limits.push('references');
      rows = rows.slice(0, 48).map(s => s.slice(0, 260));
    } catch (e) {
      if (e.code === 'ENOBUFS') limits.push('references overflow');
      else state = e.status === 1 ? 'no-match' : 'unavailable';
    }
  }
  return { names, state, rows, limits, maxHitsPerFile: 6 };
}

export function prepare(base, head, paths) {
  const renamed = new Map();
  const moves = diff(base, head, '--find-renames', '--diff-filter=R', '--name-status', '-z').split('\0');
  for (let i = 0; i + 2 < moves.length; i += 3) {
    renamed.set(moves[i + 1], moves[i + 2]);
    renamed.set(moves[i + 2], moves[i + 1]);
  }
  const changes = [];
  let size = 0;
  for (const path of paths) {
    const file = patchFor(path, base, head);
    if (renamed.has(path)) file.patch = 'Rename counterpart: ' + renamed.get(path) + '. Check both sides.\n' + file.patch;
    size += Buffer.byteLength(file.patch);
    if (size > 256 * 1024) throw Error('Patch exceeds 256 KiB');
    changes.push(file);
  }
  const rules = [];
  for (const path of ['AGENTS.md', 'CONTRIBUTING.md']) {
    if (!git('ls-tree', base, '--', path).startsWith('100644 blob ')) continue;
    const text = git('show', base + ':' + path);
    rules.push({ path, excerpt: text.slice(0, 1600), truncated: text.length > 1600 });
  }
  return { changes, references: references(changes, head), rules };
}

// Give the arbiter the enclosing code around each candidate, without resending unrelated hunks.
export function focus(base, head, pack, candidates) {
  const changes = [];
  for (const { path } of pack.changes) {
    const anchors = candidates.filter(c => c.path === path).map(c => c.anchor);
    if (!anchors.length) continue;
    const expanded = patchFor(path, base, head, 36);
    const hunks = expanded.patch.split(/(?=^@@ -\d+)/m).filter(hunk =>
      hunk.split('\n').some(line => anchors.includes(line.split(' ', 1)[0])));
    if (!anchors.every(anchor => hunks.some(h => h.includes('\n' + anchor + ' '))))
      throw Error('Missing verification context');
    changes.push({ path, patch: hunks.join('') });
  }
  const calls = new Set();
  for (const { patch } of changes) {
    for (const match of patch.matchAll(/\b([A-Za-z_]\w{4,})\(/g)) calls.add(match[1]);
  }
  const definitions = [];
  const names = [...calls].filter(name => !/^(?:catch|while|assert|expect|describe|require|import)$/.test(name)).slice(0, 20);
  if (names.length) {
    try {
      const pattern = '(function|def|fn|const|class) +(' + names.join('|') + ')\\b';
      const hits = command('git', ['--no-replace-objects', 'grep', '-I', '-n', '-E', '-A', '12', '-m', '2',
        '-e', pattern, head, '--', ...sourcePaths]);
      for (const line of hits.split('\n').slice(0, 78)) {
        if (line.startsWith(head)) definitions.push(line.slice(head.length + 1, head.length + 261));
      }
    } catch (error) {
      if (error.code === 'ENOBUFS') pack.references.limits.push('definitions overflow');
      else if (error.status !== 1) throw error;
    }
  }
  return { ...pack, changes, definitions, paths: pack.changes.map(c => c.path) };
}
