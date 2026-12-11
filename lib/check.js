'use strict';
// checkText(): line-by-line review of a file's text, built on reviewCode()
// from index.js. Pure JavaScript, no file system, so it runs anywhere.

const core = require('../index.js');

// Printable ASCII and tab: nothing to find, so most lines are skipped fast.
const PLAIN = /^[\t\x20-\x7E]*$/;
// Letters of scripts that use ZWJ and ZWNJ inside words (Persian, Arabic,
// Indic, Sinhala...): anything that is a letter or mark and not Latin,
// Greek, Cyrillic or a shared symbol.
const JOINING_SCRIPT = /^[\p{L}\p{M}]$/u;
const NOT_JOINING = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]$/u;
const PRIVATE_USE = /\p{Co}/u;

const AGENT_MESSAGE = 'Hidden character in a file an AI agent reads. Text you can\'t see here can still be read as instructions.';

function charAt(text, index) {
  if (index < 0 || index >= text.length) return '';
  const cp = text.codePointAt(index);
  return String.fromCodePoint(cp);
}

function charBefore(text, index) {
  if (index <= 0) return '';
  const lo = text.charCodeAt(index - 1);
  if (lo >= 0xDC00 && lo <= 0xDFFF && index >= 2) {
    const hi = text.charCodeAt(index - 2);
    if (hi >= 0xD800 && hi <= 0xDBFF) return text.slice(index - 2, index);
  }
  return text[index - 1];
}

// A joiner between two letters of a script that needs it is spelling, not hiding.
function scriptJoiner(line, index, cp) {
  if (cp !== 0x200C && cp !== 0x200D) return false;
  const before = charBefore(line, index);
  const after = charAt(line, index + 1);
  return [before, after].every((ch) => ch && JOINING_SCRIPT.test(ch) && !NOT_JOINING.test(ch));
}

function cpOf(finding) {
  return finding.hex ? parseInt(finding.hex.slice(2), 16) : -1;
}

// checkText(text, options) -> findings sorted by line and column.
//   options.lines  Set of 1-based line numbers to review (for example, the lines
//                  a pull request added). Default: every line.
//   options.mode   'code' (default), 'prose' or 'agent'. See lib/files.js.
// Each finding: line, column (1-based, UTF-16), severity ('high' | 'medium'),
// kind, hex, name, message, and for hidden text that decodes, `hidden`.
function checkText(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('checkText expects a string');
  if (!text) return [];
  const only = options.lines;
  const mode = options.mode || 'code';
  if (!['code', 'prose', 'agent'].includes(mode)) throw new TypeError(`unknown mode "${mode}"`);
  const findings = [];
  const lines = text.split('\n');
  let offset = 0;
  const lineStarts = [];
  for (const line of lines) { lineStarts.push(offset); offset += line.length + 1; }

  for (let i = 0; i < lines.length; i++) {
    const number = i + 1;
    if (only && !only.has(number)) continue;
    let line = lines[i];
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (PLAIN.test(line)) continue;
    // reviewCode treats an added diff line as code; the leading "+" shifts columns by one.
    const result = core.reviewCode('@@\n+' + line, { limit: Infinity });
    const keep = core.emojiParts(line);
    for (const raw of result.findings) {
      const index = raw.column - 2;
      const cp = cpOf(raw);
      const f = { ...raw, line: number, column: Math.max(1, raw.column - 1) };
      if (f.kind !== 'bidi' && f.kind !== 'bidi-unterminated' && keep[index]) continue;
      // A byte-order mark at the very start of a file is normal.
      if (cp === 0xFEFF && number === 1 && index === 0) continue;
      if (adjust(f, mode, line, index, cp)) findings.push(f);
    }
    // Private-use characters show as icons, boxes or nothing, depending on the font.
    if (mode !== 'prose') {
      for (let idx = 0; idx < line.length; ) {
        const cp = line.codePointAt(idx);
        if (cp > 0xDFFF && PRIVATE_USE.test(String.fromCodePoint(cp))) {
          findings.push({
            line: number,
            column: idx + 1,
            severity: mode === 'agent' ? 'high' : 'medium',
            kind: 'private-use',
            hex: core.hex(cp),
            name: 'Private-use character',
            message: 'Private-use character. It has no standard look, so each font shows it differently, often as nothing.'
          });
        }
        idx += cp > 0xFFFF ? 2 : 1;
      }
    }
  }

  // Text smuggled in tag characters or variation selectors: say what it says.
  if (findings.length) {
    for (const h of core.decodeHidden(text)) {
      let line = 0;
      while (line + 1 < lineStarts.length && lineStarts[line + 1] <= h.index) line++;
      const column = h.index - lineStarts[line] + 1;
      const at = findings.find((f) => f.line === line + 1 && f.column >= column && f.column < column + h.length);
      if (at) at.hidden = h.text;
    }
  }
  findings.sort((a, b) => a.line - b.line || a.column - b.column);
  return findings;
}

// Apply the rules of each mode. Returns false to drop the finding.
function adjust(f, mode, line, index, cp) {
  if (mode === 'code') {
    if (f.kind === 'zero-width' && scriptJoiner(line, index, cp)) return false;
    return true;
  }
  if (mode === 'agent') {
    if (f.kind === 'zero-width' && scriptJoiner(line, index, cp)) return false;
    if (f.kind !== 'space' && f.kind !== 'bidi-mark' && f.kind !== 'homoglyph') {
      f.severity = 'high';
      f.message = AGENT_MESSAGE;
    }
    return true;
  }
  // prose
  if (f.kind === 'bidi-mark' || f.kind === 'space') return false;
  if (f.kind === 'zero-width' && (cp === 0x200C || cp === 0x200D)) return false;
  if (f.kind === 'bidi') {
    // Overrides reorder letters; embeddings and isolates only set direction.
    if (cp === 0x202D || cp === 0x202E) return true;
    return false;
  }
  if (f.kind === 'bidi-unterminated') { f.severity = 'medium'; return true; }
  if (f.kind === 'zero-width') {
    f.severity = 'medium';
    f.message = 'Invisible character in text. It can split a word so search and spell check miss it.';
    return true;
  }
  if (f.kind === 'homoglyph') { f.severity = 'medium'; return true; }
  return true; // controls, tag characters, stray selectors
}

// Exit status for a set of findings: true when any finding is high severity,
// or any finding at all when strict is true.
function failed(findings, strict) {
  return findings.some((f) => strict || f.severity === 'high');
}

module.exports = { checkText, failed };
