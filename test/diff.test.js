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
