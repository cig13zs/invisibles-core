'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { checkText, failed } = require('../lib/check.js');

test('reports a zero-width space at its own line and column', () => {
  const f = checkText('const a = 1;\nco\u200Bnst b = 2;\n');
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].line, f[0].column, f[0].kind, f[0].severity], [2, 3, 'zero-width', 'high']);
});

test('reports a Cyrillic look-alike letter in a Latin word', () => {
  const f = checkText('let \u0430dmin = true;');
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].kind, f[0].column], ['homoglyph', 5]);
});

test('reports bidi overrides (Trojan Source), including unclosed ones', () => {
  const f = checkText('/* \u202E } \u2066if (isAdmin)\u2069 \u2066 begin admins only */');
  assert.ok(f.some((x) => x.kind === 'bidi'));
  assert.ok(f.some((x) => x.kind === 'bidi-unterminated'));
  assert.ok(failed(f, false));
});

test('leaves emoji, tabs, CRLF and plain ASCII alone', () => {
  const text = 'msg = "\u2764\uFE0F \u{1F468}\u200D\u{1F469}\u200D\u{1F467} 1\uFE0F\u20E3";\r\n\tindent();\r\n';
  assert.deepEqual(checkText(text), []);
});

test('a look-alike space is medium: it fails only with strict', () => {
  const f = checkText('x =\u00A0 1;');
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, 'medium');
  assert.equal(failed(f, false), false);
  assert.equal(failed(f, true), true);
});

test('only the requested lines are reviewed', () => {
  const text = 'a\u200Bb\nok\nc\u200Bd';
  assert.deepEqual(checkText(text, { lines: new Set([3]) }).map((x) => x.line), [3]);
});

test('ordinary right-to-left text with directional marks is not flagged as bidi override', () => {
  const f = checkText('title = "\u05E9\u05DC\u05D5\u05DD\u200F";');
  assert.ok(f.every((x) => x.kind !== 'bidi'));
});
