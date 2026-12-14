import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { posix } from 'node:path';
import { existsSync } from 'node:fs';
import { openSyntaxCache } from './cache.mjs';

const extensions = new Map([
  ['.js', 'JS'], ['.jsx', 'JSX'], ['.mjs', 'JS'], ['.cjs', 'JS'],
  ['.ts', 'TS'], ['.tsx', 'TSX'], ['.mts', 'TS'], ['.cts', 'TS'],
]);
export const sensitivePath = path => /(^|\/)(?:\.env|[^/]*\.(?:pem|key|p12|pfx)|credentials\.json)(?:[./]|$)/i.test(path)
  || /[\x00-\x1f\uFFFD]/.test(path);
export function testPath(path) {
  const base = posix.basename(path);
  return /(^|\/)(?:tests?|__tests__|specs?|e2e)\//i.test(path)
    || /^(?:tests?|specs?)(?:[._-]|$)|[._-](?:tests?|specs?)(?:\.|$)/i.test(base)
    || /[a-z0-9](?:Tests?|Spec)(?:\.|$)/.test(base);
}
// Facts past this count are dropped, so a full list cannot prove that a declaration is gone.
const factLimit = 400;

let parser;
function parserFile() {
  return fileURLToPath(new URL('../../../../../pi/node_modules/council-typescript/lib/typescript.js', import.meta.url));
}
function typescript() {
  if (parser !== undefined) return parser;
  try {
    const loaded = createRequire(import.meta.url)(parserFile());
    if (loaded.version !== '5.9.3') throw Error('unexpected parser version');
    parser = loaded;
  } catch {
    parser = null;
  }
  return parser;
}

function extension(path) {
  const base = posix.basename(path);
  return base.includes('.') ? extensions.get(posix.extname(base)) : 'SHEBANG';
}

function sourceCandidate(path) {
  return !sensitivePath(path) && Boolean(extension(path));
}

function parseTree(output) {
  const rows = new Map();
  for (const record of output.split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    if (tab < 0) continue;
    const [mode, type, oid, size] = record.slice(0, tab).split(/ +/);
    const path = record.slice(tab + 1);
    if (/[\x00-\x1f\uFFFD]/.test(path)) continue;
    const readable = (mode === '100644' || mode === '100755') && type === 'blob' && /^[a-f0-9]{40}$/.test(oid);
    rows.set(path, { mode, oid: readable ? oid : null, size: Number(size) });
  }
  return rows;
}

function tree(git, revision, paths) {
  if (!paths.length) return new Map();
  return parseTree(git('ls-tree', '-rlz', revision, '--', ...paths));
}

function readBlobs(requests, disclose) {
  const unique = new Map();
  for (const request of requests) {
    if (!unique.has(request.oid)) unique.set(request.oid, request);
  }
  const result = new Map();
  const oids = [...unique.keys()];
  if (!oids.length) return result;
  let output;
  try {
    output = execFileSync('git', ['--no-replace-objects', 'cat-file', '--batch'], {
      input: oids.join('\n') + '\n', timeout: 60000, maxBuffer: 3 * 1024 * 1024,
    });
  } catch {
    disclose('syntax unavailable');
    return result;
  }
  let offset = 0, aggregate = 0;
  for (const oid of oids) {
    const end = output.indexOf(10, offset);
    if (end < 0) break;
    const header = output.slice(offset, end).toString('ascii');
    offset = end + 1;
    const match = new RegExp('^' + oid + ' blob (\\d+)$').exec(header);
    if (!match) {
      const missing = new RegExp('^' + oid + ' missing\\n?').exec(header);
      if (!missing) break;
      continue;
    }
    const length = Number(match[1]);
    if (offset + length + 1 > output.length) break;
    const bytes = output.slice(offset, offset + length);
    offset += length;
    if (output[offset] !== 10) break;
    offset++;
    const request = unique.get(oid);
    aggregate += length;
    if (length > 128 * 1024 || aggregate > 2 * 1024 * 1024) {
      disclose('syntax truncated');
      continue;
    }
    if (bytes.length !== length) continue;
    const text = bytes.toString('utf8');
    if (text.includes('\uFFFD')) {
      disclose('syntax parse failed');
      continue;
    }
    result.set(oid, { ...request, text });
  }
  return result;
}

function scriptKind(path, executable, text) {
  const kind = extension(path);
  if (kind !== 'SHEBANG') return kind;
  if (!executable || !/^#!.*\bnode\b/.test(text.split('\n', 1)[0])) return null;
  return 'JS';
}

function lineOf(ts, source, position) {
  return ts.getLineAndCharacterOfPosition(source, position).line + 1;
}

function factsFrom(ts, path, kind, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind[kind]);
  if (source.parseDiagnostics?.length) throw Error('parse failed');
  const facts = { kind, decls: [], calls: [], imports: [], operators: [] };
  function bindingName(binding) {
    if (ts.isIdentifier(binding)) return binding.text;
    if (ts.isObjectBindingPattern(binding) || ts.isArrayBindingPattern(binding)) {
      const open = ts.isObjectBindingPattern(binding) ? '{' : '[';
      const close = ts.isObjectBindingPattern(binding) ? '}' : ']';
      return open + binding.elements.filter(item => !ts.isOmittedExpression(item)).map(item =>
        (item.dotDotDotToken ? '...' : '') + (item.propertyName ? item.propertyName.getText(source) + ':' : '')
        + bindingName(item.name)).join(',') + close;
    }
    return binding.getText(source);
  }
  function decl(node, name, params) {
    return {
      name, line: lineOf(ts, source, node.getStart(source)), end: lineOf(ts, source, node.getEnd()),
      params: params.map(param => (param.dotDotDotToken ? '...' : '') + bindingName(param.name)
        + (param.questionToken ? '?' : '') + (param.type ? ': ' + param.type.getText(source).replace(/\s+/g, ' ') : '')).slice(0, 12),
      async: Boolean(node.modifiers?.some(item => item.kind === ts.SyntaxKind.AsyncKeyword)),
      generator: Boolean(node.asteriskToken),
      body: Boolean(node.body),
    };
  }
  function declarationOwner(node) {
    if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
    if ((ts.isFunctionExpression(node) || ts.isArrowFunction(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name))
      return node.parent.name.text;
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) return node.name.text;
    return null;
  }
  // Unnamed containers share a marker: their members stay ambiguous instead of being paired by luck.
  function containerName(node) {
    if (!ts.isClassLike(node) && !ts.isObjectLiteralExpression(node)) return null;
    const name = node.name ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name : null);
    return name && ts.isIdentifier(name) ? name.text : '?';
  }
  // `within` identifies the nearest named function, `scope` also counts classes and object literals.
  function walk(node, owner, within, scope) {
    const own = declarationOwner(node);
    if (own) {
      facts.decls.push({ ...decl(node, own, node.parameters), scope });
      owner = own;
      within = scope = scope + '/' + own;
    } else {
      const container = containerName(node);
      if (container) scope += '/' + container;
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      const name = ts.isIdentifier(expression) ? expression.text
        : ts.isPropertyAccessExpression(expression) ? expression.name.text : null;
      if (name) facts.calls.push({ name, line: lineOf(ts, source, node.getStart(source)), owner });
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const from = node.moduleSpecifier.text;
      if (clause?.name) facts.imports.push({ local: clause.name.text, imported: 'default', from });
      if (clause?.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings))
          facts.imports.push({ local: clause.namedBindings.name.text, imported: '*', from });
        else for (const item of clause.namedBindings.elements)
          facts.imports.push({ local: item.name.text, imported: (item.propertyName ?? item.name).text, from });
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)
        && node.initializer && ts.isCallExpression(node.initializer)
        && ts.isIdentifier(node.initializer.expression) && node.initializer.expression.text === 'require'
        && node.initializer.arguments.length && ts.isStringLiteral(node.initializer.arguments[0])) {
      const from = node.initializer.arguments[0].text;
      for (const item of node.name.elements) {
        if (ts.isIdentifier(item.name))
          facts.imports.push({ local: item.name.text, imported: (item.propertyName ?? item.name).text, from });
      }
    }
    if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken))
      facts.operators.push({ line: lineOf(ts, source, node.operatorToken.getStart(source)), operator: node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ? '??' : '||', within });
    ts.forEachChild(node, child => walk(child, owner, within, scope));
  }
  walk(source, null, '', '');
  facts.truncated = ['decls', 'calls', 'imports', 'operators'].some(key => facts[key].length > factLimit);
  for (const list of ['decls', 'calls', 'imports', 'operators']) facts[list] = facts[list].slice(0, factLimit);
  return facts;
}

function extensionlessConsumers(git, head, names, disclose) {
  if (!names.length) return [];
  let inventory;
  try {
    inventory = git('ls-tree', '-rz', head);
  } catch {
    disclose('syntax truncated');
    return [];
  }
  const candidates = [];
  let budget = 64 * 1024, clipped = false;
  for (const [path, item] of parseTree(inventory)) {
    if (item.mode !== '100755' || posix.basename(path).includes('.') || sensitivePath(path)) continue;
    const bytes = Buffer.byteLength(path) + 1;
    if (bytes > budget) {
      clipped = true;
      break;
    }
    budget -= bytes;
    candidates.push(path);
  }
  if (clipped) disclose('syntax truncated');
  if (!candidates.length) return [];
  try {
    const matched = git('grep', '--no-textconv', '-I', '-z', '-l', '-w', '-F',
      ...names.flatMap(name => ['-e', name]), head, '--', ...candidates).split('\0').filter(Boolean)
      .map(path => path.startsWith(head + ':') ? path.slice(head.length + 1) : path);
    if (matched.length > 32) disclose('syntax truncated');
    return matched.slice(0, 32);
  } catch (error) {
    if (error.status !== 1) disclose('syntax unavailable');
    return [];
  }
}

function changedLines(change) {
  const right = new Set(), left = new Set();
  for (const anchor of change.anchors) {
    const line = Number(anchor.slice(1));
    if (anchor[0] === 'R') right.add(line);
    else left.add(line);
  }
  return { right, left };
}

function intersects(decl, lines) {
  for (const line of lines) if (line >= decl.line && line <= decl.end) return true;
  return false;
}

function sameKey(path, name) {
  return path + '\0' + name;
}

function resolveRelative(importer, specifier, known) {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  const stem = posix.normalize(posix.join(posix.dirname(importer), specifier));
  const suffixes = ['', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'];
  const choices = [];
  for (const suffix of suffixes) choices.push(stem + suffix);
  for (const suffix of suffixes.slice(1)) choices.push(posix.join(stem, 'index' + suffix));
  const alternatives = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
  const ext = posix.extname(stem);
  for (const candidate of alternatives[ext] ?? []) choices.push(stem.slice(0, -ext.length) + candidate);
  const matches = choices.filter(path => known.has(path));
  return matches.length === 1 ? matches[0] : null;
}

function signature(decl) {
  if (!decl) return 'absent';
  return (decl.async ? 'async ' : '') + (decl.generator ? 'generator ' : '') + '(' + decl.params.join(',') + ')';
}

function declarationGroups(facts) {
  const groups = new Map();
  for (const decl of facts?.decls ?? []) {
    const id = decl.scope + '/' + decl.name;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(decl);
  }
  return groups;
}

const bodies = decls => decls.filter(decl => decl.body).length;
const complete = facts => Boolean(facts) && facts.decls.length < factLimit;

function contract(decls) {
  const overloads = decls.filter(decl => !decl.body);
  return (overloads.length ? overloads : decls).map(signature).join(' | ');
}

// A head file that was skipped, unreadable or cut short says nothing about its declarations.
function headKnown(file) {
  return !file.survives || complete(file.head?.facts);
}

function deleted(file, name) {
  return headKnown(file) && !file.head?.facts.decls.some(item => item.name === name);
}

function operatorChanged(file, id, lines) {
  const before = (file.base?.facts.operators ?? []).filter(item => item.within === id && lines.left.has(item.line));
  const after = (file.head?.facts.operators ?? []).filter(item => item.within === id && lines.right.has(item.line));
  const sequence = items => items.map(item => item.operator).sort().join(',');
  const has = (items, operator) => items.some(item => item.operator === operator);
  return sequence(before) !== sequence(after)
    && ((has(before, '??') && has(after, '||')) || (has(before, '||') && has(after, '??')));
}

function changedOwners(file, lines) {
  const before = declarationGroups(file.base?.facts), after = declarationGroups(file.head?.facts);
  const owners = [];
  for (const [id, decls] of after) {
    const prior = before.get(id) ?? [];
    const touched = decls.filter(decl => intersects(decl, lines.right));
    const paired = prior.length > 0 && bodies(prior) < 2 && bodies(decls) < 2
      && complete(file.base?.facts) && complete(file.head?.facts);
    const delta = paired && contract(prior) !== contract(decls) ? contract(prior) + ' -> ' + contract(decls) : null;
    if (!touched.length && !delta && !prior.some(decl => intersects(decl, lines.left))) continue;
    const decl = decls.find(item => item.body) ?? decls[0];
    owners.push({ revision: 'head', name: decl.name, decl, delta,
      marked: bodies(decls) < 2 ? [decl] : touched, operator: paired && operatorChanged(file, id, lines) });
  }
  if (headKnown(file)) {
    for (const [id, decls] of before) {
      if (!after.has(id) && decls.some(decl => intersects(decl, lines.left)))
        owners.push({ revision: 'base', name: decls[0].name, decl: decls[0], delta: null, marked: [], operator: false });
    }
  }
  return owners;
}

function buildEdges(files) {
  const edges = [];
  for (const revision of ['head', 'base']) {
    const known = new Set([...files.keys()].filter(path => files.get(path)[revision]?.facts));
    for (const [path, file] of files) {
      const side = file[revision];
      if (!side?.facts) continue;
      const localDecls = new Set(side.facts.decls.map(item => item.name));
      const wanted = (target, name) => revision === 'head' || deleted(target, name);
      for (const call of side.facts.calls) {
        if (localDecls.has(call.name) && wanted(file, call.name))
          edges.push({ revision, targetPath: path, targetName: call.name, call, callPath: path, alias: null });
      }
      const callsByName = new Map();
      for (const call of side.facts.calls) {
        if (!callsByName.has(call.name)) callsByName.set(call.name, []);
        callsByName.get(call.name).push(call);
      }
      for (const imported of side.facts.imports) {
        if (imported.imported === 'default' || imported.imported === '*') continue;
        const targetPath = resolveRelative(path, imported.from, known);
        const target = files.get(targetPath);
        if (!targetPath || !target?.[revision]?.facts.decls.some(item => item.name === imported.imported)) continue;
        if (!wanted(target, imported.imported)) continue;
        for (const call of callsByName.get(imported.local) ?? [])
          edges.push({ revision, targetPath, targetName: imported.imported, call, callPath: path, alias: imported.local });
      }
    }
  }
  return edges;
}

function annotateRows(references, matches, annotations, render) {
  const byLocation = new Map();
  for (const annotation of annotations) {
    const key = annotation.revision + ':' + annotation.path + ':' + annotation.line;
    if (!byLocation.has(key)) byLocation.set(key, { ...annotation, labels: [] });
    const item = byLocation.get(key);
    item.priority = Math.min(item.priority, annotation.priority);
    for (const label of annotation.labels) if (!item.labels.includes(label)) item.labels.push(label);
  }
  const existing = new Map();
  for (const entry of matches) existing.set('head:' + entry.path + ':' + entry.line, entry);
  const rows = [];
  const used = new Set();
  const counts = new Map();
  let tests = 0;
  function limited() {
    if (!references.limits.includes('references')) references.limits.push('references');
  }
  function push(revision, path, line, source, labels, priority) {
    const location = revision + ':' + path + ':' + line;
    if (used.has(location)) return false;
    if (rows.length >= 48) {
      limited();
      return false;
    }
    const count = counts.get(path) ?? 0;
    if (count >= 6) {
      limited();
      return false;
    }
    if (testPath(path) && tests >= 16) {
      limited();
      return false;
    }
    const suffix = labels.length ? ' [' + labels.join('; ') + ']' : '';
    const prefix = (revision === 'head' ? '' : 'base:') + path + ':' + line + ':';
    const budget = 260 - prefix.length - suffix.length;
    const trimmed = source.trimEnd();
    if (trimmed.length > budget) limited();
    const text = trimmed.slice(0, Math.max(0, budget));
    rows.push({ row: (prefix + text + suffix).slice(0, 260), priority });
    used.add(location);
    counts.set(path, count + 1);
    if (testPath(path)) tests++;
    return true;
  }

  const lexicalRows = matches.map((entry, index) => {
    const key = 'head:' + entry.path + ':' + entry.line;
    const annotation = byLocation.get(key);
    return { entry, labels: annotation?.labels ?? [], annotation, index };
  });
  const extras = [...byLocation.values()]
    .filter(item => !existing.has(item.revision + ':' + item.path + ':' + item.line))
    .map(item => ({ item, source: render(item.revision, item.path, item.line) }))
    .filter(item => item.source !== null);

  const first = lexicalRows[0];
  const lexicalSource = entry => entry.row.slice(entry.path.length + String(entry.line).length + 2);
  if (first) push('head', first.entry.path, first.entry.line, lexicalSource(first.entry), first.labels, first.index + 100);
  const ordered = [
    ...extras.map(({ item, source }, order) => ({ revision: item.revision, path: item.path, line: item.line,
      source, labels: item.labels, priority: item.priority, order })),
    ...lexicalRows.slice(first ? 1 : 0).map(item => ({ revision: 'head', path: item.entry.path, line: item.entry.line,
      source: lexicalSource(item.entry), labels: item.labels,
      priority: item.annotation?.priority ?? item.index + 100, order: 1000 + item.index })),
  ].sort((a, b) => a.priority - b.priority || a.order - b.order);
  for (const item of ordered) push(item.revision, item.path, item.line, item.source, item.labels, item.priority);
  references.rows = rows.map(item => item.row);
}

function add(annotations, revision, path, line, label, priority) {
  annotations.push({ revision, path, line, labels: [label], priority });
}

// Changed files load first so that their owners can seed the search for consumers.
export function openEvidence({ base, head, changes, cache = true, stats = {}, engine, git, hash, mode = true }) {
  const limits = [], files = new Map(), requested = new Set(), accounted = new Set(), owners = new Map();
  let aggregate = 0, store, ts = null;
  const note = label => {
    if (!limits.includes(label)) limits.push(label);
  };

  function load(paths, capacity) {
    const selected = [];
    for (const path of paths) {
      if (requested.has(path)) continue;
      if (requested.size >= capacity) {
        note('syntax truncated');
        break;
      }
      requested.add(path);
      selected.push(path);
    }
    if (!selected.length) return;
    const before = tree(git, base, selected);
    const after = tree(git, head, selected);
    const requests = [];
    for (const path of selected) {
      for (const side of [before.get(path), after.get(path)]) {
        if (!side) continue;
        if (!side.oid || (extension(path) === 'SHEBANG' && side.mode !== '100755')) {
          // A former script or a file replaced by a link survives unread. Other extensionless files were never scripts.
          if (side === after.get(path) && (!side.oid || before.get(path)?.mode === '100755')) note('syntax unavailable');
          continue;
        }
        const added = accounted.has(side.oid) ? 0 : side.size;
        if (side.size > 128 * 1024 || aggregate + added > 2 * 1024 * 1024) {
          note('syntax truncated');
          continue;
        }
        accounted.add(side.oid);
        aggregate += added;
        requests.push({ path, ...side });
      }
    }
    const blobs = readBlobs(requests, note);
    for (const path of selected) {
      const file = { survives: after.has(path) };
      for (const [revision, side] of [['base', before.get(path)], ['head', after.get(path)]]) {
        const blob = side && blobs.get(side.oid);
        if (!blob) continue;
        const kind = scriptKind(path, side.mode === '100755', blob.text);
        if (!kind) {
          if (file.base) note('syntax unavailable');
          continue;
        }
        const key = side.oid + ':' + kind;
        let facts = store.get(key);
        if (!facts) {
          try {
            ts ??= typescript();
            facts = factsFrom(ts, path, kind, blob.text);
            store.set(key, facts);
          } catch {
            note('syntax parse failed');
            continue;
          }
        }
        if (facts.truncated) note('syntax truncated');
        file[revision] = { ...side, text: blob.text, facts, kind };
      }
      if (file.base || file.head) files.set(path, file);
    }
  }

  try {
    const changed = changes.map(change => change.path).filter(sourceCandidate);
    if (changed.length && !existsSync(parserFile())) note('syntax unavailable');
    else if (changed.length) {
      store = openSyntaxCache(process.cwd(), engine + ':typescript-5.9.3:' + hash('syntax-v1'), cache, stats);
      load(changed, 48);
      for (const change of changes) {
        const file = files.get(change.path);
        if (file) owners.set(change.path, changedOwners(file, changedLines(change)));
      }
    }
  } catch {
    note('syntax unavailable');
  }

  function relate(references, matches, consumers) {
    const lexicalPaths = consumers.filter(sourceCandidate);
    const executable = extensionlessConsumers(git, head, references.names, note).filter(sourceCandidate);
    load([
      ...lexicalPaths.filter(path => !testPath(path)),
      ...executable,
      ...lexicalPaths.filter(path => testPath(path)),
    ], 64);

    const visible = { head: new Set(), base: new Set() };
    for (const { path, patch } of changes) {
      for (const match of patch.matchAll(/^(?:[ R]|(L))(\d+) /gm))
        visible[match[1] ? 'base' : 'head'].add(sameKey(path, match[2]));
    }
    // Rows the reader already has in the patch come after every unseen row (lexical rows use 100 to 147).
    const shown = (revision, path, line) => visible[revision].has(sameKey(path, String(line))) ? 200 : 0;
    const annotations = [], queue = [], hypotheses = new Set();
    for (const [path, changed] of owners) {
      const implementations = name => files.get(path).head?.facts.decls.filter(item => item.name === name && item.body).length;
      for (const { revision, name, decl, delta, marked, operator } of changed) {
        queue.push({ revision, path, name, depth: 0 });
        for (const item of marked)
          add(annotations, 'head', path, item.line, 'changed owner ' + name, 10 + shown('head', path, item.line));
        if (delta) add(annotations, 'head', path, decl.line, 'contract ' + delta, 5);
        if (mode !== true || !operator) continue;
        add(annotations, 'head', path, decl.line, 'operator changed: check 0, false, empty string', 4);
        if (implementations(name) === 1) hypotheses.add(sameKey(path, name));
      }
    }

    const direct = new Map();
    for (const edge of buildEdges(files)) {
      const key = edge.revision + sameKey(edge.targetPath, edge.targetName);
      if (!direct.has(key)) direct.set(key, []);
      direct.get(key).push(edge);
    }
    const seen = new Set();
    const related = [];
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      const key = current.revision + sameKey(current.path, current.name);
      if (seen.has(key) || current.depth >= 2) continue;
      seen.add(key);
      for (const edge of direct.get(key) ?? []) {
        related.push({ ...edge, depth: current.depth + 1 });
        if (edge.call.owner) queue.push({ revision: edge.revision, path: edge.callPath, name: edge.call.owner, depth: current.depth + 1 });
      }
    }

    const lineCache = new Map();
    function render(revision, path, line) {
      const file = files.get(path)?.[revision];
      if (!file) return null;
      const key = revision + ':' + path;
      if (!lineCache.has(key)) lineCache.set(key, file.text.split('\n'));
      return lineCache.get(key)[line - 1] ?? null;
    }

    for (const item of related) {
      const labels = [];
      const indirect = item.depth > 1;
      labels.push((item.revision === 'base' ? 'old-side ' : '') + (indirect ? 'possible two-hop caller of ' : 'possible caller of ') + item.targetName);
      if (item.alias && item.alias !== item.targetName) labels.push('aliased as ' + item.alias);
      if (item.callPath === item.targetPath) labels.push('same-file caller');
      const callerLine = render(item.revision, item.callPath, item.call.line) ?? '';
      if (testPath(item.callPath) && /assert|expect/i.test(callerLine)) labels.push('test assertion');
      add(annotations, item.revision, item.callPath, item.call.line, labels.join('; '),
        (indirect ? 8 : 6) + shown(item.revision, item.callPath, item.call.line));
      if (item.revision === 'head' && hypotheses.has(sameKey(item.targetPath, item.targetName)))
        add(annotations, item.revision, item.callPath, item.call.line, 'operator changed: check 0, false, empty string', 15);
    }

    if (annotations.length) annotateRows(references, matches, annotations, render);
  }

  return {
    owners: path => (owners.get(path) ?? []).map(owner => owner.name),
    enrich(references, matches, consumers) {
      try {
        if (owners.size) relate(references, matches, consumers);
      } catch {
        note('syntax unavailable');
      }
      store?.close();
      for (const label of limits) if (!references.limits.includes(label)) references.limits.push(label);
    },
  };
}
