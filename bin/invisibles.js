#!/usr/bin/env node
'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');
const core = require('../index.js');
const { checkText, failed } = require('../lib/check.js');
const { addedLines } = require('../lib/diff.js');
const pkg = require('../package.json');

const HELP = `invisibles ${pkg.version}: find hidden characters, bidi controls and look-alike letters

Usage
  invisibles check [files...]       Review files (or stdin when no file is given)
  invisibles check --diff <range>   Review only the lines a git range adds, e.g. origin/main...HEAD
  invisibles clean [file]           Print the text with hidden characters removed
  invisibles clean --write <files>  Clean files in place

Options
  --strict    Fail on medium findings too (look-alike spaces, directional marks)
  --github    Print GitHub Actions annotations
  --json      Print findings as JSON
  -h, --help  Show this help
  -v, --version

check exits 1 when it finds something high severity (or anything, with --strict).
`;

const MAX_BYTES = 2 * 1024 * 1024;

function main(argv) {
  const args = argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('-') && a !== '-'));
  if (flags.has('-h') || flags.has('--help') || !args.length) { process.stdout.write(HELP); return 0; }
  if (flags.has('-v') || flags.has('--version')) { process.stdout.write(pkg.version + '\n'); return 0; }

  const [command, ...rest] = args;
  if (command === 'clean') return clean(rest, flags);
  if (command === 'check') return check(rest, flags);
  process.stderr.write(`invisibles: unknown command "${command}"\n\n${HELP}`);
  return 2;
}

function positional(rest, valueFlags = []) {
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    if (valueFlags.includes(rest[i])) { i++; continue; }
    if (rest[i] === '-' || !rest[i].startsWith('-')) out.push(rest[i]);
  }
  return out;
}

function readText(file) {
  if (file === '-') return fs.readFileSync(0, 'utf8');
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) return null;
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) return null; // binary
  return buf.toString('utf8');
}

function check(rest, flags) {
  const strict = flags.has('--strict');
  const results = [];
  const at = rest.indexOf('--diff');
  if (at !== -1) {
    const range = rest[at + 1];
    if (!range || range.startsWith('-')) { process.stderr.write('invisibles: --diff needs a git range\n'); return 2; }
    const diff = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '-U0', range, '--'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    for (const [file, lines] of addedLines(diff)) {
      let text;
      try { text = readText(file); } catch { continue; }
      if (text === null) continue;
      results.push({ file, findings: checkText(text, { lines }) });
    }
  } else {
    const files = positional(rest);
    for (const file of files.length ? files : ['-']) {
      let text;
      try { text = readText(file); } catch (err) { process.stderr.write(`invisibles: ${file}: ${err.message}\n`); return 2; }
      if (text === null) continue;
      results.push({ file: file === '-' ? '<stdin>' : file, findings: checkText(text) });
    }
  }

  const all = results.flatMap((r) => r.findings.map((f) => ({ file: r.file, ...f })));
  if (flags.has('--json')) {
    process.stdout.write(JSON.stringify(all, null, 2) + '\n');
  } else {
    for (const f of all) {
      if (flags.has('--github')) {
        const level = f.severity === 'high' || strict ? 'error' : 'warning';
        process.stdout.write(`::${level} file=${escapeProperty(f.file)},line=${f.line},col=${f.column},title=${escapeProperty(f.name + ' (' + f.hex + ')')}::${escapeData(f.message)}\n`);
      } else {
        process.stdout.write(`${f.file}:${f.line}:${f.column}: ${f.severity}: ${f.name}${f.hex ? ' (' + f.hex + ')' : ''}. ${f.message}\n`);
      }
    }
    const files = results.length;
    process.stderr.write(all.length
      ? `invisibles: ${all.length} finding${all.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'} checked\n`
      : `invisibles: nothing hidden in ${files} file${files === 1 ? '' : 's'} checked\n`);
  }
  return failed(all, strict) ? 1 : 0;
}

function clean(rest, flags) {
  const files = positional(rest);
  if (flags.has('--write')) {
    if (!files.length) { process.stderr.write('invisibles: clean --write needs files\n'); return 2; }
    for (const file of files) {
      const text = readText(file);
      if (text === null) continue;
      const out = core.clean(text);
      if (out !== text) { fs.writeFileSync(file, out); process.stderr.write(`cleaned ${file}\n`); }
    }
    return 0;
  }
  const text = readText(files[0] || '-');
  if (text !== null) process.stdout.write(core.clean(text));
  return 0;
}

// GitHub workflow command escaping.
function escapeData(s) { return String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'); }
function escapeProperty(s) { return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C'); }

process.exitCode = main(process.argv);
