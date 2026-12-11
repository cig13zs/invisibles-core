'use strict';
// checkText(): line-by-line review of a file's text, built on reviewCode()
// from index.js. Pure JavaScript, no file system, so it runs anywhere.

const core = require('../index.js');

// Printable ASCII and tab: nothing to find, so most lines are skipped fast.
const PLAIN = /^[\t\x20-\x7E]*$/;
// Letters and marks of the scripts whose spelling uses ZWJ and ZWNJ inside
// words: Arabic (Persian, Urdu), Syriac, N'Ko, Mongolian, the Indic scripts
// and Sinhala. A joiner anywhere else is not spelling.
const JOINING_SCRIPT = new RegExp('^(?=[\\p{L}\\p{M}])[' + [
  'Arabic', 'Syriac', 'Nko', 'Mongolian', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya',
  'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala'
].map((s) => '\\p{Script_Extensions=' + s + '}').join('') + ']$', 'u');
// Scripts written without spaces, where U+200B marks word breaks.
const NO_SPACE_SCRIPT = /^[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]$/u;
// Letters that take a single variation selector to pick a glyph form.
const SELECTOR_BASE = /^[\p{Script=Han}\p{Script=Mongolian}]$/u;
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
  return [before, after].every((ch) => ch && JOINING_SCRIPT.test(ch));
}

// U+200B between two Thai, Lao, Khmer or Myanmar letters marks a word break.
function wordBreak(line, index, cp) {
  if (cp !== 0x200B) return false;
  const before = charBefore(line, index);
  const after = charAt(line, index + 1);
  return [before, after].every((ch) => ch && NO_SPACE_SCRIPT.test(ch));
}

// An isolate around right-to-left words (a Hebrew or Arabic name in an
// English sentence) is how translations keep word order right.
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;
function isolatesRtl(line, index, cp) {
  let start = index, end = index;
  if (cp === 0x2069) {
    start = -1;
    for (let i = index - 1; i >= 0; i--) {
      const c = line.charCodeAt(i);
      if (c >= 0x2066 && c <= 0x2068) { start = i; break; }
    }
    if (start === -1) return false;
  } else {
    end = line.indexOf('\u2069', index);
    if (end === -1) return false;
  }
  return RTL.test(line.slice(start + 1, end));
}

function isSelector(cp) {
  return (cp >= 0xFE00 && cp <= 0xFE0F) || (cp >= 0xE0100 && cp <= 0xE01EF) ||
    (cp >= 0x180B && cp <= 0x180D) || cp === 0x180F;
}

// One variation selector right after a Han or Mongolian letter picks a glyph
// form. A run of them, or one after anything else, can carry hidden bytes.
function glyphSelector(line, index, cp) {
  if (!isSelector(cp)) return false;
  const before = charBefore(line, index);
  if (!before || !SELECTOR_BASE.test(before)) return false;
  const width = cp > 0xFFFF ? 2 : 1;
  const next = line.codePointAt(index + width);
  return next === undefined || !isSelector(next);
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
  // Old Mac files end lines with CR alone. One CR with no newline anywhere is
  // the classic trick that makes a terminal print over the start of a line.
  const crOnly = !text.includes('\n') && (text.match(/\r/g) || []).length >= 2;
  const lines = crOnly ? text.split('\r') : text.split('\n');
  if (crOnly && (!only || only.has(1))) {
    findings.push({
      line: 1, column: 1, severity: 'medium', kind: 'control', hex: 'U+000D', name: 'Carriage return',
      message: 'This file ends lines with a carriage return alone. Terminals print each line over the one before.'
    });
  }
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
      // A form feed at the start of a line is an old page break (Emacs, C, Python).
      if (cp === 0x0C && index === 0) continue;
      if (glyphSelector(line, index, cp)) continue;
      if (cp === 0x0C) { f.severity = 'medium'; f.message = 'Form feed in the middle of a line. Editors show it as a box or nothing.'; }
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
  if (f.kind === 'zero-width' && wordBreak(line, index, cp) && mode !== 'prose') {
    f.severity = 'medium';
    f.message = 'Zero-width space between letters. Thai, Lao, Khmer and Myanmar text use it for word breaks; in code it splits a name.';
  }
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
  if (f.kind === 'soft-hyphen') return false;
  if (f.kind === 'zero-width' && wordBreak(line, index, cp)) return false;
  if (f.kind === 'bidi') {
    // Overrides reorder letters. Isolates can still hide text in a rendered
    // page, so they stay at medium. Embeddings only set direction.
    if (cp === 0x202D || cp === 0x202E) return true;
    if (cp >= 0x2066 && cp <= 0x2069) {
      if (isolatesRtl(line, index, cp)) return false;
      f.severity = 'medium';
      return true;
    }
    return false;
  }
  if (f.kind === 'bidi-unterminated') { f.severity = 'medium'; return true; }
  if (f.kind === 'zero-width') {
    f.severity = 'medium';
    f.message = 'Invisible character in text. It can split a word so search and spell check miss it.';
    return true;
  }
  // A look-alike hostname is a phishing link wherever it is written.
  if (f.kind === 'homoglyph' && !f.host) { f.severity = 'medium'; return true; }
  return true; // controls, tag characters, stray selectors
}

// Exit status for a set of findings: true when any finding is high severity,
// or any finding at all when strict is true.
function failed(findings, strict) {
  return findings.some((f) => strict || f.severity === 'high');
}

module.exports = { checkText, failed };
