'use strict';
// parseDiff(diffText) -> { files, text, binary }
//   files:  Map of path -> Set of 1-based line numbers the diff adds in the new file.
//   text:   Set of every path the diff shows as text, added lines or not.
//   binary: Set of paths git reported as "Binary files ... differ". Only a
//           hint: a name with " and " in it can confuse this line, so the CLI
//           takes its file list from `git diff --name-only -z` instead.
// Expects `git diff` output (any context size). Deleted files are left out.
//
// Hunks are read by their line counts, so an added line whose text starts
// with "++ " (shown as "+++ ") or "-- " (shown as "--- ") is still read as
// content and can't pose as a file header.

const HUNK = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function parseDiff(diffText) {
  const files = new Map();
  const text = new Set();
  const binary = new Set();
  if (typeof diffText !== 'string') return { files, text, binary };
  const lines = diffText.split('\n');
  let current = null;
  let oldLeft = 0;
  let newLeft = 0;
  let next = 0;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.endsWith('\r')) line = line.slice(0, -1);

    if (oldLeft > 0 || newLeft > 0) {
      // Inside a hunk: every line is content until both counts are used up.
      const sign = line.charAt(0);
      if (sign === '+') { if (current) current.add(next); next++; newLeft--; }
      else if (sign === '-') { oldLeft--; }
      else if (sign === ' ' || line === '') { next++; newLeft--; oldLeft--; }
      // "\ No newline at end of file" uses up neither count.
      continue;
    }

    if (line.startsWith('diff --git ')) { current = null; continue; }
    if (line.startsWith('+++ ')) {
      const target = stripTab(line.slice(4));
      if (target === '/dev/null') { current = null; continue; }
      const path = stripPrefix(unquote(target));
      current = files.get(path) || new Set();
      files.set(path, current);
      text.add(path);
      continue;
    }
    if (line.startsWith('Binary files ') && line.endsWith(' differ')) {
      const m = / and (.+) differ$/.exec(line);
      if (m && m[1] !== '/dev/null') binary.add(stripPrefix(unquote(m[1])));
      current = null;
      continue;
    }
    const hunk = HUNK.exec(line);
    if (hunk) {
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      next = Number(hunk[2]);
      newLeft = hunk[3] === undefined ? 1 : Number(hunk[3]);
    }
  }
  for (const [path, set] of files) if (!set.size) files.delete(path);
  return { files, text, binary };
}

// The added-line map alone.
function addedLines(diffText) {
  return parseDiff(diffText).files;
}

// git ends a path that contains a space with a tab on the ---/+++ lines.
function stripTab(target) {
  const tab = target.indexOf('\t');
  return tab === -1 ? target : target.slice(0, tab);
}

function stripPrefix(path) {
  return path.replace(/^[ab]\//, '');
}

// git quotes paths with unusual bytes as "b/caf\303\251.txt".
function unquote(path) {
  if (!(path.length >= 2 && path.startsWith('"') && path.endsWith('"'))) return path;
  const body = path.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') { bytes.push(...Buffer.from(c, 'utf8')); continue; }
    const n = body[++i];
    if (n === undefined) break;
    if (/[0-7]/.test(n)) { bytes.push(parseInt(body.substr(i, 3), 8)); i += 2; continue; }
    const map = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
    bytes.push(map[n] !== undefined ? map[n] : n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
}

module.exports = { parseDiff, addedLines, unquote };
