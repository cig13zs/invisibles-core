'use strict';
// Output formats for the CLI: plain text, GitHub annotations, a job summary
// in Markdown, and SARIF 2.1.0 for code scanning.

const pkg = require('../package.json');

function label(f) {
  if (!f.hex) return f.name;
  const name = f.name && f.name !== f.hex ? f.name : RULES[f.kind] || 'Hidden character';
  return `${name} (${f.hex})`;
}

function plain(f) {
  const hidden = f.hidden ? ` Hidden text: "${oneLine(f.hidden)}"` : '';
  return `${f.file}:${f.line}:${f.column}: ${f.severity}: ${label(f)}. ${f.message}${hidden}`;
}

function oneLine(s, max = 300) {
  const t = String(s).replace(/[\r\n\t]+/g, ' ');
  return t.length > max ? t.slice(0, max) + '...' : t;
}

// GitHub shows only the first 10 errors and 10 warnings of a step, so findings
// on one line share one annotation, and the job summary lists everything.
function annotations(findings, strict) {
  const groups = new Map();
  for (const f of findings) {
    const key = f.file + '\0' + f.line;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const out = [];
  for (const group of groups.values()) {
    const first = group[0];
    const high = group.some((f) => f.severity === 'high');
    const level = high || strict ? 'error' : 'warning';
    const title = group.length === 1 ? label(first) : `${group.length} findings: ${label(first)} and more`;
    const message = group.length === 1
      ? first.message + (first.hidden ? ` Hidden text: "${oneLine(first.hidden)}"` : '')
      : group.map((f) => `Column ${f.column}: ${label(f)}. ${f.message}${f.hidden ? ` Hidden text: "${oneLine(f.hidden)}"` : ''}`).join('\n');
    out.push(`::${level} file=${escapeProperty(first.file)},line=${first.line},col=${first.column},title=${escapeProperty('Invisibles: ' + title)}::${escapeData(message)}`);
  }
  return out;
}

function escapeData(s) { return String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'); }
function escapeProperty(s) { return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C'); }

function cell(s) {
  return oneLine(s, 200).replace(/\|/g, '\\|').replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

function summary({ findings, checked, skipped, allowed, strict, range, configSource }) {
  const high = findings.filter((f) => f.severity === 'high').length;
  const medium = findings.length - high;
  const fail = findings.some((f) => strict || f.severity === 'high');
  const lines = [];
  lines.push(`## Invisibles: ${findings.length ? (fail ? 'hidden characters found' : 'worth a look') : 'nothing hidden'}`);
  lines.push('');
  lines.push(`${checked} file${checked === 1 ? '' : 's'} checked${range ? ` (lines added in \`${range}\`)` : ''}. ` +
    `${high} high, ${medium} medium${allowed ? `, ${allowed} allowed by the config` : ''}.`);
  if (configSource) lines.push('', `Config: ${configSource}.`);
  if (findings.length) {
    lines.push('', '| File | Line | Severity | Character | What it means |', '|---|---|---|---|---|');
    for (const f of findings.slice(0, 200)) {
      const hidden = f.hidden ? ` Hidden text: "${f.hidden}"` : '';
      lines.push(`| ${cell(f.file)} | ${f.line}:${f.column} | ${f.severity} | ${cell(label(f))} | ${cell(f.message + hidden)} |`);
    }
    if (findings.length > 200) lines.push('', `${findings.length - 200} more not shown. Run \`invisibles check\` locally for the full list.`);
    lines.push('', 'To see them in your editor, run `npx invisibles-core check <file>`. To remove the hidden ones, `npx invisibles-core clean --write <file>`.');
  }
  if (skipped.length) {
    lines.push('', `Skipped as binary: ${skipped.slice(0, 20).map((s) => '`' + s + '`').join(', ')}${skipped.length > 20 ? ' and more' : ''}.`);
  }
  return lines.join('\n') + '\n';
}

const RULES = {
  bidi: 'Bidirectional control (Trojan Source)',
  'bidi-unterminated': 'Unclosed bidirectional control',
  'bidi-mark': 'Directional mark in code',
  'zero-width': 'Invisible character',
  space: 'Look-alike space',
  control: 'Control character',
  'soft-hyphen': 'Soft hyphen',
  'variation-selector': 'Stray variation selector',
  'tag-char': 'Tag character',
  'private-use': 'Private-use character',
  homoglyph: 'Look-alike letter',
  encoding: 'Not valid UTF-8'
};

function sarif(findings) {
  const kinds = [...new Set(findings.map((f) => f.kind))];
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'invisibles',
          version: pkg.version,
          informationUri: 'https://github.com/cig13zs/invisibles-core',
          rules: kinds.map((k) => ({
            id: k,
            name: k.replace(/(^|-)(\w)/g, (m, d, c) => c.toUpperCase()),
            shortDescription: { text: RULES[k] || k },
            helpUri: 'https://github.com/cig13zs/invisibles-core#what-it-finds',
            properties: { tags: ['security'], 'security-severity': k === 'bidi' || k === 'tag-char' || k === 'homoglyph' ? '8.0' : '5.0' }
          }))
        }
      },
      results: findings.map((f) => ({
        ruleId: f.kind,
        level: f.severity === 'high' ? 'error' : 'warning',
        message: { text: `${label(f)}. ${f.message}${f.hidden ? ` Hidden text: "${oneLine(f.hidden)}"` : ''}` },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: f.file.split('/').map(encodeURIComponent).join('/') },
            region: { startLine: f.line, startColumn: f.column }
          }
        }]
      }))
    }]
  };
}

module.exports = { plain, annotations, summary, sarif, escapeData, escapeProperty, label };
