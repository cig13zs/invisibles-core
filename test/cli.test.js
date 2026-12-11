'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'invisibles.js');
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', ...opts });

test('check fails on a hidden character and names the place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const file = path.join(dir, 'a.js');
  fs.writeFileSync(file, 'ok();\nco\u200Bnst x = 1;\n');
  const r = run(['check', file]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.js:2:3: high: Zero-Width Space \(U\+200B\)/);
});

test('check passes on clean input from stdin', () => {
  const r = run(['check'], { input: 'plain text\n' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('--github prints annotations', () => {
  const r = run(['check', '--github'], { input: 'x = "\u202E";\n' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error file=<stdin>,line=1,col=6,title=/m);
});

test('clean prints text without hidden characters', () => {
  const r = run(['clean'], { input: 'he\u200Bllo\u00A0world' });
  assert.equal(r.stdout, 'hello world');
});

test('--diff reviews only the lines a commit range adds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-git-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'old.js'), 'legacy\u200B();\n');
  git('add', '.'); git('commit', '-qm', 'base');
  fs.appendFileSync(path.join(dir, 'old.js'), 'fine();\nnew\u200B();\n');
  git('add', '.'); git('commit', '-qm', 'change');
  const r = run(['check', '--diff', 'HEAD~1..HEAD'], { cwd: dir });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /old\.js:3:4:/);
  assert.doesNotMatch(r.stdout, /old\.js:1:/);
});
