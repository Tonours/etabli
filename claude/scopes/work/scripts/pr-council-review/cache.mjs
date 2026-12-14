import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, lstatSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

const sha256 = data => createHash('sha256').update(data).digest('hex');

function checksum(version, facts) {
  return sha256(JSON.stringify({ version, facts }));
}

function unusable() {
  return { get: () => undefined, set: () => {}, close: () => {}, enabled: false };
}

function privateFile(path, sizeLimit) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && !stat.isSymbolicLink() && stat.uid === process.getuid()
      && (stat.mode & 0o077) === 0 && stat.size <= sizeLimit;
  } catch {
    return false;
  }
}

export function openSyntaxCache(cwd, version, enabled = true, stats = {}) {
  if (!enabled) return unusable();
  let dir;
  try {
    dir = join(homedir(), '.pr-council-syntax');
    if (existsSync(dir)) {
      const stat = lstatSync(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700)
        return unusable();
    } else {
      mkdirSync(dir, { mode: 0o700 });
    }
  } catch {
    return unusable();
  }

  const file = join(dir, sha256(cwd) + '.json');
  let facts = {};
  let dirty = false;
  if (privateFile(file, 4 * 1024 * 1024)) {
    try {
      const decoded = JSON.parse(readFileSync(file, 'utf8'));
      if (decoded.version === version && decoded.facts && typeof decoded.facts === 'object'
          && decoded.checksum === checksum(version, decoded.facts))
        facts = decoded.facts;
    } catch {
      // Corruption and IO failures are treated as a cold cache.
    }
  }

  return {
    enabled: true,
    get(key) {
      if (Object.hasOwn(facts, key)) {
        stats.hits = (stats.hits ?? 0) + 1;
        return facts[key];
      }
      stats.misses = (stats.misses ?? 0) + 1;
      return undefined;
    },
    set(key, value) {
      facts[key] = value;
      dirty = true;
    },
    close() {
      if (!dirty) return;
      try {
        let encoded = JSON.stringify({ version, facts, checksum: checksum(version, facts) });
        if (Buffer.byteLength(encoded) > 4 * 1024 * 1024) {
          const keys = Object.keys(facts).slice(-32);
          facts = Object.fromEntries(keys.map(key => [key, facts[key]]));
          encoded = JSON.stringify({ version, facts, checksum: checksum(version, facts) });
        }
        if (Buffer.byteLength(encoded) > 4 * 1024 * 1024) return;
        const temporary = file + '.' + process.pid + '.' + Date.now() + '.tmp';
        const fd = openSync(temporary, 'wx', 0o600);
        try {
          const bytes = Buffer.from(encoded);
          for (let offset = 0; offset < bytes.length;)
            offset += writeSync(fd, bytes, offset, bytes.length - offset);
        } finally { closeSync(fd); }
        renameSync(temporary, file);
      } catch {
        // A cache write must never affect the review.
      }
    },
  };
}
