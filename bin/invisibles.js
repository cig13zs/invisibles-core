#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const core = require('../index.js');
const { checkText, failed } = require('../lib/check.js');
const { parseDiff } = require('../lib/diff.js');
const { modeFor, ignored, matches, isTextName } = require('../lib/files.js');
const report = require('../lib/report.js');
const pkg = require('../package.json');

const HELP = `invisibles ${pkg.version}: find hidden characters, bidi controls and look-alike letters

Usage
  invisibles check [paths...]        Check files and folders (stdin when none is given)
  invisibles check --diff <range>    Check only the lines a git range adds, e.g. origin/main..HEAD
  invisibles check --all             Check every file git tracks
  invisibles clean [file]            Print the file with hidden characters removed
  invisibles clean --write <files>   Clean files in place

Options
  --strict          Fail on medium findings too (look-alike spaces, directional marks)
  --mode <mode>     Treat every file as code, prose or agent instead of going by its name
  --config <file>   Read settings from this file instead of .invisibles.json
  --no-config       Ignore .invisibles.json
  --github          Print GitHub Actions annotations and a job summary
  --json            Print the result as JSON
  --sarif <file>    Also write a SARIF report for code scanning
  -h, --help        Show this help
  -v, --version     Show the version

Exit status: 0 nothing to fix, 1 findings (high severity, or any with --strict),
2 a usage error or a file that couldn't be checked.
`;

const MAX_BYTES = 20 * 1024 * 1024;
const VALUE_FLAGS = new Set(['--diff', '--mode', '--config', '--sarif']);
const BOOL_FLAGS = new Set(['--strict', '--github', '--json', '--all', '--no-config', '--write', '-h', '--help', '-v', '--version']);
const CONFIG_KEYS = new Set(['ignore', 'prose', 'code', 'agent', 'allow', 'strict']);

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { flags: new Set(), values: {}, positional: [] };
  let rest = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (rest || a === '-' || !a.startsWith('-')) { opts.positional.push(a); continue; }
    if (a === '--') { rest = true; continue; }
    const eq = a.indexOf('=');
    const name = eq === -1 ? a : a.slice(0, eq);
    if (VALUE_FLAGS.has(name)) {
      const value = eq === -1 ? argv[++i] : a.slice(eq + 1);
      if (value === undefined || value === '') throw new UsageError(`${name} needs a value`);
      opts.values[name] = value;
    } else if (BOOL_FLAGS.has(a)) {
      opts.flags.add(a);
    } else {
      throw new UsageError(`unknown option "${a}"`);
    }
  }
  return opts;
}

function main(argv) {
  let opts;
  try { opts = parseArgs(argv.slice(2)); } catch (err) { return usage(err.message); }
  const { flags } = opts;
  if (flags.has('-h') || flags.has('--help') || !argv.slice(2).length) { process.stdout.write(HELP); return 0; }
  if (flags.has('-v') || flags.has('--version')) { process.stdout.write(pkg.version + '\n'); return 0; }
  const [command, ...positional] = opts.positional;
  opts.positional = positional;
  try {
    if (command === 'check') return check(opts);
    if (command === 'clean') return clean(opts);
  } catch (err) {
    if (err instanceof UsageError) return usage(err.message);
    process.stderr.write(`invisibles: ${err.message}\n`);
    return 2;
  }
  return usage(command ? `unknown command "${command}"` : 'no command given');
}

function usage(message) {
  process.stderr.write(`invisibles: ${message}\nRun "invisibles --help" for usage.\n`);
  return 2;
}

// --- git ------------------------------------------------------------------

function git(args, cwd, encoding = 'utf8') {
  return execFileSync('git', args, { cwd, encoding, maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function toplevel() {
  try { return git(['rev-parse', '--show-toplevel']).trim(); }
  catch { throw new UsageError('this needs a git repository, and the current folder is not inside one'); }
}

function verifyRev(rev, top) {
  if (rev.startsWith('-')) throw new UsageError(`"${rev}" is not a git revision`);
  try { return git(['rev-parse', '--verify', '--quiet', '--end-of-options', rev + '^{commit}'], top).trim(); }
  catch { throw new UsageError(`git doesn't know the revision "${rev}". In a shallow clone, fetch it first.`); }
}

// "a..b" / "a...b" -> { left: 'a', right: 'b' }; a single revision compares to the working tree.
function splitRange(range) {
  const m = /^(.*?)(\.\.\.?)(.*)$/.exec(range);
  if (!m) return { left: range, right: null };
  return { left: m[1] || 'HEAD', right: m[3] || 'HEAD' };
}

// --- config -----------------------------------------------------------------

function parseConfig(text, source) {
  let data;
  try { data = JSON.parse(text); } catch (err) { throw new UsageError(`${source} is not valid JSON: ${err.message}`); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new UsageError(`${source} must hold a JSON object`);
  for (const key of Object.keys(data)) {
    if (key === '$schema') continue;
    if (!CONFIG_KEYS.has(key)) throw new UsageError(`${source}: unknown setting "${key}"`);
  }
  for (const key of ['ignore', 'prose', 'code', 'agent']) {
    if (data[key] !== undefined && !(Array.isArray(data[key]) && data[key].every((g) => typeof g === 'string'))) {
      throw new UsageError(`${source}: "${key}" must be a list of path patterns`);
    }
  }
  const allow = [];
  for (const [i, entry] of (data.allow || []).entries()) {
    const where = `${source}: allow[${i}]`;
    if (!entry || typeof entry !== 'object') throw new UsageError(`${where} must be an object`);
    const chars = [].concat(entry.chars || entry.char || []);
    if (!chars.length) throw new UsageError(`${where} needs "chars", such as ["U+200D"]`);
    const cps = chars.map((c) => {
      const m = /^U\+([0-9A-Fa-f]{4,6})$/.exec(String(c));
      if (!m) throw new UsageError(`${where}: "${c}" should look like "U+200D"`);
      return 'U+' + m[1].toUpperCase().padStart(4, '0');
    });
    if (typeof entry.reason !== 'string' || !entry.reason.trim()) {
      throw new UsageError(`${where} needs a "reason", so the next reader knows why it is allowed`);
    }
    if (entry.paths !== undefined && !(Array.isArray(entry.paths) && entry.paths.every((g) => typeof g === 'string'))) {
      throw new UsageError(`${where}: "paths" must be a list of path patterns`);
    }
    allow.push({ hex: new Set(cps), paths: entry.paths, reason: entry.reason });
  }
  return { ...data, allow, source };
}

function loadConfig(opts, top, baseRev) {
  if (opts.flags.has('--no-config')) return {};
  const explicit = opts.values['--config'];
  if (explicit) {
    let text;
    try { text = fs.readFileSync(explicit, 'utf8'); } catch (err) { throw new UsageError(`can't read ${explicit}: ${err.code || err.message}`); }
    return parseConfig(text, explicit);
  }
  if (baseRev) {
    // In --diff mode the settings come from the base commit, so a change
    // can't loosen the check that reviews it.
    let text = null;
    try { text = git(['show', `${baseRev}:.invisibles.json`], top); } catch { /* no config in the base */ }
    return text === null ? {} : parseConfig(text, `.invisibles.json at ${baseRev}`);
  }
  for (const dir of [...new Set([process.cwd(), top].filter(Boolean))]) {
    const file = path.join(dir, '.invisibles.json');
    if (fs.existsSync(file)) return parseConfig(fs.readFileSync(file, 'utf8'), path.relative(process.cwd(), file) || '.invisibles.json');
  }
  return {};
}

function allowedBy(config, f) {
  return (config.allow || []).some((a) => a.hex.has(f.hex) && (!a.paths || matches(f.file, a.paths)));
}

// --- reading files ----------------------------------------------------------

const FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const LOSSY = new TextDecoder('utf-8', { ignoreBOM: true });

// Share of control bytes (other than tab, newline, CR and form feed) in the
// first 8000 bytes. Images, archives and fonts are full of them; a script
// with one planted NUL byte is not.
function looksBinary(buf) {
  const head = buf.subarray(0, 8000);
  if (!head.includes(0)) return false;
  let odd = 0;
  for (const b of head) if (b < 0x20 && b !== 9 && b !== 10 && b !== 13 && b !== 12) odd++;
  return odd / head.length > 0.1;
}

// decode(buffer, name) -> { text, invalid } or { binary: true }.
// Only a file that really looks binary is skipped, and never one with a text
// name, so a script can't dodge the check with a NUL byte or broken UTF-8.
// Text that isn't valid UTF-8 is read anyway and reported.
function decode(buf, name) {
  // UTF-16 with a byte-order mark (Windows .reg, .rc and some .txt files).
  if (buf.length >= 2 && ((buf[0] === 0xFF && buf[1] === 0xFE) || (buf[0] === 0xFE && buf[1] === 0xFF))) {
    try {
      const enc = buf[0] === 0xFF ? 'utf-16le' : 'utf-16be';
      return { text: '\uFEFF' + new TextDecoder(enc, { fatal: true }).decode(buf), invalid: false };
    } catch { /* not really UTF-16: fall through */ }
  }
  if (looksBinary(buf) && !isTextName(name)) return { binary: true };
  try {
    return { text: FATAL.decode(buf), invalid: false };
  } catch {
    return { text: LOSSY.decode(buf), invalid: true };
  }
}

function encodingFinding() {
  return {
    line: 1, column: 1, severity: 'medium', kind: 'encoding', hex: '', name: 'Not valid UTF-8',
    message: 'This file has bytes that aren\'t valid UTF-8. They were read as \uFFFD, so what an editor shows may differ.'
  };
}

// --- check ------------------------------------------------------------------

function check(opts) {
  const { flags, values } = opts;
  const strict = flags.has('--strict');
  const forced = values['--mode'];
  if (forced && !['code', 'prose', 'agent'].includes(forced)) throw new UsageError('--mode is code, prose or agent');
  const state = { findings: [], skipped: [], errors: [], allowed: 0, checked: 0, ignored: 0 };
  let config = {};
  let range = null;

  const add = (file, text, invalid, lines) => {
    const mode = forced || modeFor(file, config);
    let found = checkText(text, { mode, lines: mode === 'agent' ? undefined : lines });
    if (invalid) found = [encodingFinding(), ...found];
    state.checked++;
    for (const f of found) {
      const entry = { file, mode, ...f };
      if (allowedBy(config, entry)) { state.allowed++; continue; }
      state.findings.push(entry);
    }
  };

  if (values['--diff'] !== undefined) {
    range = values['--diff'];
    const top = toplevel();
    const { left, right } = splitRange(range);
    verifyRev(left, top);
    if (right) verifyRev(right, top);
    config = loadConfig(opts, top, left);
    let diff;
    try {
      diff = git(['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv',
        '--no-renames', '--submodule=short', '-U0', range, '--'], top);
    } catch (err) {
      throw new Error(`git diff ${range} failed: ${String(err.stderr || err.message).trim()}`);
    }
    const { files, text } = parseDiff(diff);
    // The list of changed files comes from git itself, NUL-separated, so no
    // file name can be mistaken for another. A changed file whose added lines
    // the diff doesn't show (git calls it binary) is checked whole.
    let names;
    try {
      names = git(['-c', 'core.quotePath=false', 'diff', '--name-only', '-z', '--no-renames',
        '--diff-filter=d', '--no-ext-diff', range, '--'], top).split('\0').filter(Boolean);
    } catch (err) {
      throw new Error(`git diff ${range} failed: ${String(err.stderr || err.message).trim()}`);
    }
    for (const file of names) {
      if (ignored(file, config)) { state.ignored++; continue; }
      if (text.has(file) && !files.has(file)) continue; // only lines removed
      const buf = readRevision(top, right, file, state);
      if (!buf) continue;
      const decoded = decode(buf, file);
      if (decoded.binary) { state.skipped.push(file); continue; }
      add(file, decoded.text, decoded.invalid, files.has(file) ? files.get(file) : undefined);
    }
  } else if (flags.has('--all')) {
    const top = toplevel();
    config = loadConfig(opts, top, null);
    const list = git(['-c', 'core.quotePath=false', 'ls-files', '-z'], top).split('\0').filter(Boolean);
    for (const file of list) {
      if (ignored(file, config)) { state.ignored++; continue; }
      const full = path.join(top, file);
      let stat;
      try { stat = fs.lstatSync(full); } catch { continue; } // deleted in the working tree
      if (!stat.isFile()) continue; // symlinks and submodules
      readAndCheck(full, file, state, add);
    }
  } else {
    let top = null;
    try { top = git(['rev-parse', '--show-toplevel']).trim(); } catch { /* not in git: fine */ }
    config = loadConfig(opts, top, null);
    const targets = opts.positional.length ? opts.positional : ['-'];
    for (const target of targets) {
      if (target === '-') {
        const buf = fs.readFileSync(0);
        const decoded = decode(buf, forced ? 'stdin.txt' : 'stdin.js');
        if (decoded.binary) { state.skipped.push('<stdin>'); continue; }
        add('<stdin>', decoded.text, decoded.invalid);
        continue;
      }
      let stat;
      try { stat = fs.statSync(target); } catch (err) { state.errors.push(`${target}: ${err.code === 'ENOENT' ? 'no such file or folder' : err.message}`); continue; }
      if (stat.isDirectory()) walk(target, config, state, add);
      else readAndCheck(target, posix(target), state, add);
    }
  }

  return finish(state, { strict, flags, values, range, config });
}

function posix(p) {
  return p.split(path.sep).join('/').replace(/^\.\//, '');
}

function walk(dir, config, state, add) {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); }
    catch (err) { state.errors.push(`${posix(current)}: ${err.message}`); continue; }
    entries.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const rel = posix(path.relative(process.cwd(), full));
      if (ignored(rel, config, true) || ignored(rel + '/', config, true)) { state.ignored++; continue; }
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) readAndCheck(full, rel, state, add);
      // Symlinks are not followed.
    }
  }
}

function readAndCheck(full, name, state, add) {
  let buf;
  try {
    const stat = fs.statSync(full);
    if (stat.size > MAX_BYTES) { state.errors.push(`${name}: larger than 20 MB, so it was not checked. List it under "ignore" in .invisibles.json if that is expected.`); return; }
    buf = fs.readFileSync(full);
  } catch (err) { state.errors.push(`${name}: ${err.message}`); return; }
  const decoded = decode(buf, name);
  if (decoded.binary) { state.skipped.push(name); return; }
  add(name, decoded.text, decoded.invalid);
}

function readRevision(top, rev, file, state) {
  try {
    if (!rev) {
      const full = path.join(top, file);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) return Buffer.from(fs.readlinkSync(full));
      if (stat.size > MAX_BYTES) throw Object.assign(new Error('too big'), { code: 'ENOBUFS' });
      return fs.readFileSync(full);
    }
    const spec = `${rev}:${file}`;
    const type = git(['cat-file', '-t', spec], top).trim();
    if (type === 'commit') return null; // a submodule pointer
    const size = Number(git(['cat-file', '-s', spec], top).trim());
    if (size > MAX_BYTES) throw Object.assign(new Error('too big'), { code: 'ENOBUFS' });
    return git(['cat-file', 'blob', spec], top, 'buffer');
  } catch (err) {
    if (err.code === 'ENOBUFS') state.errors.push(`${file}: larger than 20 MB, so it was not checked. List it under "ignore" in .invisibles.json if that is expected.`);
    else if (err.code === 'ENOENT') return null; // deleted in the working tree
    else state.errors.push(`${file}: could not read it from git (${String(err.stderr || err.message).trim()})`);
    return null;
  }
}

function finish(state, { strict, flags, values, range, config }) {
  const { findings, skipped, errors } = state;
  if (values['--sarif']) {
    fs.writeFileSync(values['--sarif'], JSON.stringify(report.sarif(findings), null, 2) + '\n');
  }
  if (flags.has('--json')) {
    process.stdout.write(JSON.stringify({ findings, checked: state.checked, allowed: state.allowed, skipped, errors }, null, 2) + '\n');
  } else if (flags.has('--github')) {
    for (const line of report.annotations(findings, strict)) process.stdout.write(line + '\n');
    for (const e of errors) process.stdout.write(`::error title=Invisibles::${report.escapeData(e)}\n`);
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (file) {
      try {
        fs.appendFileSync(file, report.summary({ findings, checked: state.checked, skipped, allowed: state.allowed, strict, range, configSource: config.source }));
      } catch { /* the summary is a convenience */ }
    }
  } else {
    for (const f of findings) process.stdout.write(report.plain(f) + '\n');
  }
  for (const e of errors) process.stderr.write(`invisibles: ${e}\n`);
  const n = state.checked;
  const files = `${n} file${n === 1 ? '' : 's'} checked`;
  const extra = [
    state.allowed ? `${state.allowed} allowed by config` : '',
    skipped.length ? `${skipped.length} binary skipped` : '',
    state.ignored ? `${state.ignored} ignored` : ''
  ].filter(Boolean).join(', ');
  process.stderr.write(findings.length
    ? `invisibles: ${findings.length} finding${findings.length === 1 ? '' : 's'}, ${files}${extra ? ` (${extra})` : ''}\n`
    : `invisibles: nothing hidden, ${files}${extra ? ` (${extra})` : ''}\n`);
  if (errors.length) return 2;
  return failed(findings, strict) ? 1 : 0;
}

// --- clean ------------------------------------------------------------------

function clean(opts) {
  const files = opts.positional;
  if (!opts.flags.has('--write')) {
    if (files.length > 1) throw new UsageError('clean prints one file. To clean several, use clean --write <files>');
    const target = files[0] || '-';
    let buf;
    try { buf = target === '-' ? fs.readFileSync(0) : fs.readFileSync(target); }
    catch (err) { throw new Error(`${target}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`); }
    process.stdout.write(cleanText(LOSSY.decode(buf)));
    return 0;
  }
  if (!files.length) throw new UsageError('clean --write needs at least one file');
  let status = 0;
  for (const file of files) {
    let stat;
    try { stat = fs.lstatSync(file); } catch (err) { process.stderr.write(`invisibles: ${file}: ${err.code === 'ENOENT' ? 'no such file' : err.message}\n`); status = 2; continue; }
    if (stat.isSymbolicLink()) { process.stderr.write(`invisibles: ${file}: is a symlink, left alone. Clean the file it points to.\n`); status = 2; continue; }
    if (!stat.isFile()) { process.stderr.write(`invisibles: ${file}: not a file\n`); status = 2; continue; }
    const buf = fs.readFileSync(file);
    let text;
    try { text = FATAL.decode(buf); } catch {
      process.stderr.write(`invisibles: ${file}: not valid UTF-8, left alone so no bytes are lost\n`);
      status = 2;
      continue;
    }
    const out = cleanText(text);
    if (out !== text) { fs.writeFileSync(file, out); process.stderr.write(`cleaned ${file}\n`); }
  }
  return status;
}

// Keep a byte-order mark at the very start; clean everything else.
function cleanText(text) {
  return text.charCodeAt(0) === 0xFEFF ? '\uFEFF' + core.clean(text.slice(1)) : core.clean(text);
}

process.exitCode = main(process.argv);
