'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { addedLines } = require('../lib/diff.js');

const sample = [
  'diff --git a/src/a.js b/src/a.js',
  'index 1..2 100644',
  '--- a/src/a.js',
  '+++ b/src/a.js',
  '@@ -3,0 +4,2 @@ function x() {',
  '+one',
  '+two',
  '@@ -10 +12 @@',
  '-old',
  '+new',
  'diff --git a/gone.txt b/gone.txt',
  'deleted file mode 100644',
  '--- a/gone.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/caf\u00E9.md b/caf\u00E9.md',
  '--- /dev/null',
  '+++ "b/caf\\303\\251 2.md"',
  '@@ -0,0 +1 @@',
  '+hi',
  ''
].join('\n');

test('maps added lines to new-file line numbers and skips deleted files', () => {
  const m = addedLines(sample);
  assert.deepEqual([...m.keys()], ['src/a.js', 'caf\u00E9 2.md']);
  assert.deepEqual([...m.get('src/a.js')], [4, 5, 12]);
  assert.deepEqual([...m.get('caf\u00E9 2.md')], [1]);
});

test('counts context lines when the diff has context', () => {
  const m = addedLines('+++ b/x\n@@ -1,3 +1,4 @@\n a\n+b\n c\n+d\n');
  assert.deepEqual([...m.get('x')], [2, 4]);
});

const { parseDiff } = require('../lib/diff.js');

test('an added line that starts with "++ " cannot pose as a file header', () => {
  const diff = [
    'diff --git a/a.js b/a.js',
    '--- a/a.js',
    '+++ b/a.js',
    '@@ -1,0 +1,3 @@',
    '+++ b/decoy.js',
    '+--- a/decoy.js',
    '+evil();',
    ''
  ].join('\n');
  const m = addedLines(diff);
  assert.deepEqual([...m.keys()], ['a.js']);
  assert.deepEqual([...m.get('a.js')], [1, 2, 3]);
});

test('a path with a space (git adds a tab after it) is read correctly', () => {
  const m = addedLines('--- a/my file.js\t\n+++ b/my file.js\t\n@@ -0,0 +1 @@\n+x\n');
  assert.deepEqual([...m.keys()], ['my file.js']);
});

test('binary files are listed so the caller can decide', () => {
  const r = parseDiff('diff --git a/x.js b/x.js\nindex 1..2 100644\nBinary files a/x.js and b/x.js differ\n');
  assert.deepEqual([...r.binary], ['x.js']);
  assert.equal(r.files.size, 0);
});

test('a hunk header with no counts means one line', () => {
  const m = addedLines('+++ b/y\n@@ -3 +3 @@\n-old\n+new\n+++ b/z\n@@ -0,0 +1 @@\n+z\n');
  assert.deepEqual([...m.get('y')], [3]);
  assert.deepEqual([...m.get('z')], [1]);
});
