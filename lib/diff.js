'use strict';
// addedLines(diffText) -> Map of file path -> Set of 1-based line numbers that the
// diff adds in the new version of the file. Expects `git diff -U0` output; works
// with any context size. Deleted files are left out.

function addedLines(diffText) {
  const files = new Map();
  if (typeof diffText !== 'string') return files;
  let current = null;
  let next = 0;
  for (const raw of diffText.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('diff --git ')) { current = null; continue; }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4);
      if (target === '/dev/null') { current = null; continue; }
      const path = unquote(target).replace(/^b\//, '');
      current = files.get(path) || new Set();
      files.set(path, current);
      continue;
    }
    if (line.startsWith('--- ')) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) { next = Number(hunk[1]); continue; }
    if (!current || !next) continue;
    if (line.startsWith('+')) { current.add(next); next++; }
    else if (line.startsWith(' ')) next++;
    // '-' lines and "\ No newline at end of file" do not move the new-file counter.
  }
  for (const [path, set] of files) if (!set.size) files.delete(path);
  return files;
}

// git quotes paths with unusual bytes as "b/caf\303\251.txt".
function unquote(path) {
  if (!(path.startsWith('"') && path.endsWith('"'))) return path;
  const body = path.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') { bytes.push(...Buffer.from(c, 'utf8')); continue; }
    const n = body[++i];
    if (/[0-7]/.test(n)) { bytes.push(parseInt(body.substr(i, 3), 8)); i += 2; continue; }
    const map = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
    bytes.push(map[n] !== undefined ? map[n] : n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
}

module.exports = { addedLines };
