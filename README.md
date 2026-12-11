# invisibles-core

Find the characters you can't see before they get into your code: zero-width spaces, look-alike spaces, bidirectional controls (Trojan Source), tag characters, variation selectors, and Latin words with a Cyrillic or Greek letter mixed in.

It comes three ways, with no dependencies:

- a **GitHub Action** that flags these characters on the lines a pull request adds
- a **CLI** for your terminal or pre-commit hook
- a **library** for Node and the browser

It is the engine of the [Invisibles](https://chromewebstore.google.com/detail/ehfmbdppopedenilpgmhofcdibkilmbe) browser extension.

## GitHub Action

```yaml
name: Invisibles
on: pull_request
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: cig13zs/invisibles-core@v0
```

Only lines the pull request adds are checked, so old files don't fail a new change. Each finding shows up as an annotation on the line. The check fails on high-severity findings (invisible characters, bidi overrides, look-alike letters).

| Input | Default | What it does |
|---|---|---|
| `base` | the pull request's base commit | Ref or SHA to compare against, for use outside pull requests |
| `strict` | `false` | Also fail on look-alike spaces and directional marks |

## CLI

```sh
npx invisibles-core check src/**/*.js         # review files
git diff -U0 | npx invisibles-core check -    # review text from stdin
npx invisibles-core check --diff origin/main..HEAD   # only lines the branch adds
npx invisibles-core clean notes.md > clean.md
npx invisibles-core clean --write notes.md
```

Installed locally, the command is `invisibles`. Options: `--strict`, `--github` (Actions annotations), `--json`.

```
src/auth.js:12:5: high: Look-alike a (U+0430). Look-alike letter U+0430. The word resembles "admin", and it is not that spelling.
```

`check` exits 1 when it finds something high severity (or anything, with `--strict`).

## Library

```js
const invisibles = require('invisibles-core');

invisibles.scan('he\u200Bllo').total;           // 1
invisibles.clean('he\u200Bllo\u00A0world');   // 'hello world'
invisibles.reviewCode(diffText).verdict;         // 'clean' | 'review' | 'block'
invisibles.homoglyphs('p\u0430ypal.com').urls;   // a hostname that looks like paypal.com
invisibles.decodeHidden(text);                   // text smuggled in tag characters
```

In the browser, load `index.js` with a script tag and use `window.Invisibles`. Types are included.

## What it leaves alone

- Emoji built with joiners and selectors (👨‍👩‍👧, ❤️, 1️⃣, flags)
- Tabs, line breaks and CRLF
- Directional marks in right-to-left prose, which Hebrew and Arabic need
- Em dashes and smart quotes: they are visible punctuation, not hidden characters

It finds characters, not authors. It can't tell who wrote a piece of text and doesn't read statistical watermarks.

## Privacy

Everything runs locally. Nothing is sent anywhere.

## Support

invisibles-core is free and MIT-licensed. If it saved you a bad merge, you can buy me a coffee on [Ko-fi](https://ko-fi.com/jju1s).
