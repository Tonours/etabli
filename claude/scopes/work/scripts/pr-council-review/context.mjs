import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { openEvidence, sensitivePath, testPath } from './evidence.mjs';

export const hash = data => createHash('sha256').update(data).digest('hex');
export const oid = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const engine = hash(['context.mjs', 'evidence.mjs', 'cache.mjs', 'readers.mjs', 'council.mjs', 'run.sh']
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

function checkPatch(path, patch) {
  if (!patch || !patch.startsWith('diff --git ')
      || /^Binary files |^GIT binary patch|^(?:(?:new|deleted) file|old|new) mode 160000|^index .* 160000$/m.test(patch)
      || patch.includes('\uFFFD')) throw Error('Unreadable or non-text change');
  return annotate(path, patch);
}

function patchFor(path, base, head, radius = 6) {
  const patch = git('-c', 'diff.suppressBlankEmpty=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color',
    '--ignore-submodules=none', '--no-relative', '--unified=' + radius, base, head, '--', path);
  return checkPatch(path, patch);
}

function patches(paths, base, head, radius = 6) {
  const output = git('-c', 'diff.suppressBlankEmpty=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color',
    '--ignore-submodules=none', '--no-relative', '--raw', '-z', '--patch', '--unified=' + radius, base, head, '--', ...paths);
  const end = output.indexOf('\0\0');
  if (end < 0) return null;
  const raw = output.slice(0, end).split('\0');
  const parts = output.slice(end + 2).split(/(?=^diff --git )/m).filter(Boolean);
  if (!raw.length || raw.length % 2 || raw.length / 2 !== parts.length) return null;
  const entries = [];
  const seen = new Set();
  for (let i = 0; i < raw.length; i += 2) {
    const meta = raw[i], path = raw[i + 1];
    if (!/^:[0-7]{6} [0-7]{6} [a-f0-9]{7,40} [a-f0-9]{7,40} [AMDTCUX]$/.test(meta) || seen.has(path)) return null;
    seen.add(path);
    entries.push({ path, patch: parts[i / 2] });
  }
  const expected = new Set(paths);
  if (expected.size !== paths.length) return null;
  const extra = entries.filter(entry => !expected.has(entry.path));
  if (extra.some(entry => ![...expected].some(path => seen.has(path) && entry.path.startsWith(path + '/')))) return null;
  const byPath = new Map(entries.filter(entry => expected.has(entry.path)).map(entry => [entry.path, entry.patch]));
  if (byPath.size !== expected.size) return null;
  return paths.map(path => checkPatch(path, byPath.get(path)));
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
const extendedSourcePaths = [...sourcePaths, '*.cjs', '*.mts', '*.cts'];

function grepRows(output, head) {
  const rows = [];
  let position = 0;
  while (position < output.length) {
    if (output[position] === '\n') position++;
    if (output.startsWith('--\n', position)) {
      position += 3;
      continue;
    }
    const zero = output.indexOf('\0', position);
    if (zero < 0) break;
    const prefix = output.slice(position, zero);
    const second = output.indexOf('\0', zero + 1);
    if (!prefix.startsWith(head + ':') || second < 0) break;
    const newline = output.indexOf('\n', second + 1);
    const line = Number(output.slice(zero + 1, second));
    const text = output.slice(second + 1, newline < 0 ? output.length : newline);
    if (Number.isInteger(line)) {
      const path = prefix.slice(head.length + 1);
      rows.push({ path, line, row: path + ':' + line + ':' + text });
    }
    if (newline < 0) break;
    position = newline + 1;
  }
  return rows;
}

function balance(entries, limits) {
  if (entries.length < 2) return entries;
  const first = entries[0], rest = entries.slice(1), files = new Set([first.path]);
  const production = [], testsFirst = [], deferredProduction = [], deferredTests = [];
  for (const entry of rest) {
    const test = testPath(entry.path);
    if (!files.has(entry.path)) {
      files.add(entry.path);
      (test ? testsFirst : production).push(entry);
    } else (test ? deferredTests : deferredProduction).push(entry);
  }
  const ordered = [first, ...production, ...testsFirst, ...deferredProduction, ...deferredTests];
  let tests = 0, capped = false;
  const result = [];
  for (const entry of ordered) {
    if (testPath(entry.path)) {
      if (tests >= 16) {
        capped = true;
        continue;
      }
      tests++;
    }
    result.push(entry);
  }
  if (capped && limits && !limits.includes('references')) limits.push('references');
  return result;
}

const ignoredName = /^(?:test|expect|describe|require|return|catch|while|assert|import|beforeEach)$/;

function patchNames(patch) {
  const names = [];
  for (const row of patch.split('\n')) {
    const match = /^(?:[LR]\d+ [+-]|@@ .*? @@ )\s*(?:(?:export|pub|async|private|public|static|default)\s+)*(?:(?:function|fn|class|const|def|interface|type)\s+([A-Za-z_]\w{3,})|([A-Za-z_]\w{3,})\s*\()/.exec(row);
    if (match && !ignoredName.test(match[1] || match[2])) names.push(match[1] || match[2]);
  }
  return names;
}

// Every file proposes a name before any file proposes its next one.
function interleave(lists) {
  const result = [];
  for (let index = 0; lists.some(list => index < list.length); index++)
    for (const list of lists) if (index < list.length) result.push(list[index]);
  return result;
}

const mentions = (entry, name) => new RegExp('\\b' + name + '\\b').test(entry.row.slice(entry.path.length));

// Git stops at the first matches of a file. Keep one line per name before repeating any of them.
function diversify(entries, names) {
  if (entries.length <= 6) return entries;
  const kept = new Set();
  for (const name of names) {
    const matches = entry => mentions(entry, name);
    const fresh = [...kept].some(matches) ? null : entries.find(matches);
    if (fresh) kept.add(fresh);
    if (kept.size === 6) break;
  }
  for (const entry of entries) if (kept.size < 6) kept.add(entry);
  return entries.filter(entry => kept.has(entry));
}

// Lexical references are navigation hints. Dynamic calls and aliases can be absent.
function lexical(changes, head, analysis, evidence) {
  const searchable = name => /^[A-Za-z_]\w{3,}$/.test(name) && !ignoredName.test(name);
  const owners = changes.map(({ path }) => evidence?.owners(path) ?? []);
  const proposed = changes.map(({ patch }, index) => [
    ...owners[index].filter(searchable),
    ...patchNames(patch),
  ].filter((name, index, list) => list.indexOf(name) === index));
  const symbols = new Set(evidence ? interleave(proposed) : proposed.flat());
  const names = [...symbols].slice(0, 20);
  const limits = symbols.size > names.length || !owners.flat().every(searchable) ? ['symbols'] : [];
  let entries = [], consumers = [], state = names.length ? 'sampled' : 'no-symbol';
  if (names.length) {
    try {
      const visible = new Set();
      for (const { path, patch } of changes) {
        for (const match of patch.matchAll(/^[ R](\d+) /gm)) visible.add(path + ':' + match[1]);
      }
      if (analysis === false) {
        const hits = command('git', ['--no-replace-objects', 'grep', '--no-textconv', '-I', '-n', '-w', '-F', '-m', '6',
          ...names.flatMap(name => ['-e', name]), head, '--', ...sourcePaths]);
        const rows = hits.trimEnd().split('\n').map(s => s.slice(head.length + 1))
          .filter(s => !visible.has(s.match(/^(.+?:\d+):/)?.[1]) && !/(^|\/)(?:\.env|.*\.pem|.*\.key|credentials\.json)(:|\.)/i.test(s))
          .sort((a, b) => Number(/test|spec/i.test(b)) - Number(/test|spec/i.test(a)))
          .slice(0, 49);
        if (rows.length > 48 || rows.some(s => s.length > 260)) limits.push('references');
        entries = rows.slice(0, 48).map(row => {
          const match = /^(.+?):(\d+):/.exec(row);
          return { path: match?.[1] ?? '', line: Number(match?.[2]), row: row.slice(0, 260) };
        });
      } else {
        const search = limit => grepRows(command('git', ['--no-replace-objects', 'grep', '--no-textconv', '-I', '-z', '-n', '-w', '-F',
          '-m', String(limit), ...names.flatMap(name => ['-e', name]), head, '--', ...extendedSourcePaths]), head);
        let hits, clipped = false;
        try {
          hits = search(evidence ? 48 : 6);
        } catch (error) {
          if (error.code !== 'ENOBUFS' || !evidence) throw error;
          hits = search(6);
          clipped = true;
        }
        const perFile = new Map();
        for (const entry of hits) {
          if (!perFile.has(entry.path)) perFile.set(entry.path, []);
          perFile.get(entry.path).push(entry);
        }
        if (clipped || (evidence && [...perFile.values()].some(rows => rows.length >= 48))) limits.push('references');
        const owned = names.filter(name => owners.flat().includes(name));
        const unseen = [...perFile.values()]
          .map(rows => rows.filter(entry => !visible.has(entry.path + ':' + entry.line) && !sensitivePath(entry.path)))
          .filter(rows => rows.length);
        const wanted = [...owned, ...names.filter(name => !owned.includes(name))];
        // The syntax pass looks past the 48 rows below, starting with files that name a changed owner.
        const callers = rows => rows.some(entry => owned.some(name => mentions(entry, name)));
        consumers = [...unseen.filter(callers), ...unseen.filter(rows => !callers(rows))].map(rows => rows[0].path);
        entries = unseen.flatMap(rows => evidence ? diversify(rows, wanted) : rows.slice(0, 6))
          .sort((a, b) => Number(testPath(b.path)) - Number(testPath(a.path)));
        entries = balance(entries, limits);
        if (!limits.includes('references') && (entries.length > 48 || entries.some(s => s.row.length > 260)))
          limits.push('references');
        entries = entries.slice(0, 48);
      }
    } catch (e) {
      if (e.code === 'ENOBUFS') limits.push('references overflow');
      else state = e.status === 1 ? 'no-match' : 'unavailable';
    }
  }
  const rows = entries.map(s => s.row.slice(0, 260));
  return [{ names, state, rows, limits, maxHitsPerFile: 6 }, entries, consumers];
}

export function prepare(base, head, paths, { cache = true, stats = {}, analysis = true } = {}) {
  const renamed = new Map();
  const moves = diff(base, head, '--find-renames', '--diff-filter=R', '--name-status', '-z').split('\0');
  for (let i = 0; i + 2 < moves.length; i += 3) {
    renamed.set(moves[i + 1], moves[i + 2]);
    renamed.set(moves[i + 2], moves[i + 1]);
  }
  const batched = patches(paths, base, head);
  const ordered = batched ?? paths.map(path => patchFor(path, base, head));
  const changes = [];
  let size = 0;
  for (const file of ordered) {
    if (renamed.has(file.path)) file.patch = 'Rename counterpart: ' + renamed.get(file.path) + '. Check both sides.\n' + file.patch;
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
  const evidence = analysis === true || analysis === 'relations'
    ? openEvidence({ base, head, changes, cache, stats, engine, git, hash, mode: analysis }) : null;
  const [references, matches, consumers] = lexical(changes, head, analysis, evidence);
  evidence?.enrich(references, matches, consumers);
  return { changes, references, rules };
}

// Give the arbiter the enclosing code around each candidate, without resending unrelated hunks.
export function focus(base, head, pack, candidates) {
  const wanted = pack.changes.filter(({ path }) => candidates.some(c => c.path === path)).map(c => c.path);
  const ordered = wanted.length ? patches(wanted, base, head, 36) ?? wanted.map(path => patchFor(path, base, head, 36)) : [];
  const expanded = new Map(ordered.map(file => [file.path, file]));
  const changes = [];
  for (const { path } of pack.changes) {
    const anchors = candidates.filter(c => c.path === path).map(c => c.anchor);
    if (!anchors.length) continue;
    const file = expanded.get(path);
    if (!file) throw Error('Missing verification context');
    const hunks = file.patch.split(/(?=^@@ -\d+)/m).filter(hunk =>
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
      const hits = command('git', ['--no-replace-objects', 'grep', '--no-textconv', '-I', '-z', '-n', '-E', '-A', '12', '-m', '2',
        '-e', pattern, head, '--', ...extendedSourcePaths]);
      const declaration = new RegExp(pattern);
      for (const entry of grepRows(hits, head).slice(0, 78)) {
        if (sensitivePath(entry.path)) continue;
        const text = entry.row.slice(entry.path.length + String(entry.line).length + 2);
        const separator = declaration.test(text) ? ':' : '-';
        definitions.push((entry.path + separator + entry.line + separator + text).slice(0, 260));
      }
    } catch (error) {
      if (error.code === 'ENOBUFS') pack.references.limits.push('definitions overflow');
      else if (error.status !== 1) throw error;
    }
  }
  return { ...pack, changes, definitions, paths: pack.changes.map(c => c.path) };
}
