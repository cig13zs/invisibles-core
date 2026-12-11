'use strict';
// Which rules a file gets, from its path. Pure functions: no file system here,
// so this also runs in a browser or a bundler.
//
//   agent  instructions an AI agent reads (AGENTS.md, CLAUDE.md, Cursor rules,
//          Copilot instructions, SKILL.md, MCP configs). Any hidden character
//          is high severity, because that is where hidden prompts are planted.
//   prose  docs and translations. Directional marks, no-break spaces and
//          joiners that languages need are left alone; overrides still count.
//   code   everything else.

const AGENT = [
  'AGENTS.md', 'AGENT.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GEMINI.md', 'CONVENTIONS.md',
  '.cursorrules', '**/.cursor/**', '.windsurfrules', '**/.windsurf/**', '.clinerules', '**/.clinerules/**',
  '**/.roo/**', '.roorules', '**/.continue/**', '**/.claude/**', '**/.codex/**', '**/.gemini/**', '**/.junie/**',
  '**/.github/copilot-instructions.md', '**/.github/instructions/**', '**/.github/prompts/**',
  '**/.github/chatmodes/**', '**/.github/agents/**',
  '*.prompt.md', '*.instructions.md', '*.chatmode.md', '*.agent.md', 'SKILL.md',
  '.mcp.json', 'mcp.json', 'mcp_config.json', 'claude_desktop_config.json',
  'llms.txt', 'llms-full.txt', '.aider.conf.yml'
];

const PROSE = [
  '*.md', '*.markdown', '*.mdx', '*.txt', '*.rst', '*.adoc', '*.asciidoc', '*.org',
  '*.po', '*.pot', '*.strings', '*.stringsdict', '*.xliff', '*.xlf', '*.arb', '*.ftl', '*.resx',
  '*.srt', '*.vtt',
  'LICENSE', 'LICENCE', 'COPYING', 'NOTICE', 'AUTHORS', 'CHANGELOG', 'HISTORY', 'CONTRIBUTORS'
];

// Files with a prose extension that build tools read as code or settings.
const CODE_NAMES = [
  'CMakeLists.txt', 'requirements*.txt', 'constraints*.txt', 'robots.txt', 'go.work.txt', '*.cmake.txt'
];

// Translation folders. Only data files in them count as prose; a script in a
// folder called i18n is still code.
const PROSE_DIRS = [
  '**/locales/**', '**/locale/**', '**/i18n/**', '**/l10n/**', '**/lang/**', '**/langs/**',
  '**/translations/**', '**/_locales/**', '**/messages/**'
];
const DATA_EXT = /\.(json|json5|ya?ml|toml|ini|xml|txt|csv|tsv|properties)$/i;

// Skipped only when walking a folder. A file git tracks is always checked,
// even inside a node_modules folder someone committed.
const DEFAULT_IGNORE = ['.git', 'node_modules'];

const cache = new Map();

// Glob rules, close to .gitignore: "*" stays inside one folder, "**" crosses
// folders, and a pattern with no "/" matches the file or folder name anywhere.
function globToRegExp(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  const anywhere = !g.replace(/\/$/, '').includes('/');
  if (g.startsWith('/')) g = g.slice(1);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // A folder name (or "dir/") covers everything inside it.
  const out = new RegExp('^' + (anywhere ? '(?:.*/)?' : '') + re.replace(/\/$/, '') + '(?:/.*)?$');
  cache.set(glob, out);
  return out;
}

function matches(path, globs) {
  if (!globs || !globs.length) return false;
  const p = String(path).replace(/\\/g, '/').replace(/^\.\//, '');
  return globs.some((g) => globToRegExp(g).test(p));
}

// modeFor(path, config) -> 'agent' | 'prose' | 'code'. A config's own lists win
// over the defaults, in the order code, agent, prose.
function modeFor(path, config = {}) {
  if (matches(path, config.code)) return 'code';
  if (matches(path, config.agent)) return 'agent';
  if (matches(path, config.prose)) return 'prose';
  if (matches(path, AGENT)) return 'agent';
  if (matches(path, CODE_NAMES)) return 'code';
  if (matches(path, PROSE)) return 'prose';
  // LICENSE.md and CHANGELOG.txt are prose; LICENSE.js is code.
  if (/(?:^|\/)(?:LICEN[CS]E|COPYING|CHANGELOG|HISTORY)[.-][^/]*\.(?:md|markdown|txt|rst|adoc)$/i.test(path)) return 'prose';
  if (DATA_EXT.test(path) && matches(path, PROSE_DIRS)) return 'prose';
  return 'code';
}

// ignored(path, config, walking): config.ignore always applies; the default
// list only when walking a folder.
function ignored(path, config = {}, walking = false) {
  return (walking && matches(path, DEFAULT_IGNORE)) || matches(path, config.ignore);
}

// Extensions that are text even when they hold a NUL byte or bytes that aren't
// valid UTF-8. Such a file is still checked, never skipped as binary.
const TEXT_EXT = new Set(('js mjs cjs jsx ts mts cts tsx json jsonc json5 md mdx txt py pyi rb go rs java kt kts ' +
  'c h cc cpp cxx hpp hh m mm cs fs vb php swift sh bash zsh fish ps1 psm1 bat cmd yml yaml toml ini cfg conf ' +
  'env html htm xhtml css scss sass less vue svelte astro sql graphql gql proto xml svg lua pl pm r scala sc dart ' +
  'ex exs erl hrl hs elm ml mli clj cljs edn groovy gradle tf tfvars hcl nix zig v sol vy move cairo ' +
  'dockerfile makefile mk cmake rst adoc po pot properties lock csv tsv ipynb').split(' '));

function isTextName(path) {
  const base = String(path).split('/').pop().toLowerCase();
  if (base === 'dockerfile' || base === 'makefile' || base.startsWith('.env')) return true;
  const dot = base.lastIndexOf('.');
  return dot !== -1 && TEXT_EXT.has(base.slice(dot + 1));
}

module.exports = { modeFor, ignored, matches, globToRegExp, isTextName, AGENT, PROSE, PROSE_DIRS, CODE_NAMES, DEFAULT_IGNORE };
