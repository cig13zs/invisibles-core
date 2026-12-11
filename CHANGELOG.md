# Changelog

## 0.1.0 (unreleased)

First version: the detection engine from the Invisibles extension as a library, an `invisibles` CLI and a GitHub Action.

Before release it went through four simulated reviews (a security review, a maintainer, a first-time user, and research on similar tools). What came out of them:

- **Closed ways around the check.** An added line starting with `++ ` can no longer pose as a file header. Files git shows as binary through `.gitattributes`, files with a NUL byte, files with a space in the name, and runs from a subfolder are all checked now. Nothing is skipped silently: binaries are counted, and files that can't be read fail the run.
- **No cap on findings.** Emoji joiners or padding can't push a real finding past the old limit of 30.
- **More hidden characters.** Every default-ignorable code point (Hangul fillers, Mongolian selectors, shorthand controls and more), lone surrogates, carriage returns inside a line, and private-use characters.
- **More look-alike letters.** Letters after a dot (`user.admin`, `process.env.SECRET`), in paths and in URLs, plus Cyrillic shha, komi de, Armenian oh and Greek nu.
- **Fewer false alarms.** A byte-order mark at the start of a file, directional marks and no-break spaces in docs and translations, paired isolates in translations, and joiners inside Persian or Hindi words are left alone.
- **AI agent files.** AGENTS.md, CLAUDE.md, Cursor and Copilot rules, SKILL.md and MCP configs are checked whole, every hidden character is high severity, and hidden text is decoded so you can read it.
- **Settings.** `.invisibles.json` with `ignore` paths and an `allow` list that needs a reason for each entry. In `--diff` mode it is read from the base commit, so a pull request can't loosen its own check.
- **Reports.** One annotation per line, a job summary with every finding, `--sarif` for code scanning, and `--json`.
- **Action.** Works on pull requests, merge queues and pushes, checks every file when there is no base, and stops with a clear error when the checked-out commit is the base (a `pull_request_target` mistake).
- **CLI.** Folders, `--all`, `--mode`, tidy errors for unknown options, missing files and bad revisions, `clean --write` on several files that keeps a leading byte-order mark and leaves symlinks alone.
- **Packaging.** ES module and CommonJS entries, `checkText` exported, `invisibles-core/core` for browsers, fuller types, and a pre-commit hook.
- **Speed.** A long dotted line no longer slows the check to a crawl.
