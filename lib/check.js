'use strict';
// Line-by-line review of source text, built on reviewCode() from index.js.
// Every line is reviewed as code, so hidden characters and look-alike letters
// are reported wherever they appear, not only on lines that look like code.
// Emoji that use joiners or selectors on purpose are left alone.

const core = require('../index.js');

// Printable ASCII, tab and CR: nothing to find, so most lines are skipped fast.
const PLAIN = /^[\t\r\x20-\x7E]*$/;

// checkText(text, { lines }) -> findings sorted by line and column.
// lines: optional Set of 1-based line numbers to review (for example, the lines a
// pull request added). Each finding has line, column (1-based, UTF-16), severity
// ('high' or 'medium'), kind, hex, name and message.
function checkText(text, options = {}) {
  if (typeof text !== 'string' || !text) return [];
  const only = options.lines;
  const findings = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const number = i + 1;
    if (only && !only.has(number)) continue;
    const line = lines[i];
    if (PLAIN.test(line)) continue;
    // reviewCode treats an added diff line as code; the leading "+" shifts columns by one.
    const result = core.reviewCode('@@\n+' + line);
    const keep = core.emojiParts(line);
    for (const f of result.findings) {
      const index = f.column - 2;
      if (f.kind !== 'bidi' && f.kind !== 'bidi-unterminated' && keep[index]) continue;
      findings.push({ ...f, line: number, column: Math.max(1, f.column - 1) });
    }
  }
  return findings;
}

// Exit status for a set of findings: 1 when any finding is high severity, or any
// finding at all when strict is true; otherwise 0.
function failed(findings, strict) {
  return findings.some((f) => strict || f.severity === 'high');
}

module.exports = { checkText, failed };
