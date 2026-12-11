export type Category =
  | 'zero-width'
  | 'space'
  | 'bidi'
  | 'control'
  | 'soft-hyphen'
  | 'variation-selector'
  | 'tag-char'
  | (string & {});

export interface ScanFinding {
  /** UTF-16 index in the text. */
  index: number;
  cp: number;
  hex: string;
  name: string;
  category: Category;
}

export interface ScanResult {
  findings: ScanFinding[];
  counts: Record<string, number>;
  total: number;
  /** Joiners, selectors and tag letters left alone because they are part of an emoji. */
  emojiKept: number;
}

export interface ReviewFinding {
  line: number;
  /** 1-based, in UTF-16 code units. */
  column: number;
  severity: 'high' | 'medium';
  kind: string;
  /** "U+200B"; empty for a finding about a whole line. */
  hex: string;
  name: string;
  message: string;
}

export type Mode = 'code' | 'prose' | 'agent';

export interface CheckFinding extends ReviewFinding {
  /** Text hidden in tag characters or variation selectors, decoded. */
  hidden?: string;
}

export interface ReviewResult {
  verdict: 'clean' | 'review' | 'block';
  diff: boolean;
  scannedLines: number;
  findings: ReviewFinding[];
}

export interface HomoglyphFinding {
  index: number;
  cp: number;
  hex: string;
  name: string;
  looksLike: string;
  kind: string;
  word: string;
  wordIndex: number;
  wordSkeleton: string;
}

export type Segment =
  | { text: string; hidden?: undefined }
  | { hidden: true; label: string; hex: string; category: Category };

/** Find every hidden character. Emoji stay whole. */
export function scan(text: string): ScanResult;
/** Remove hidden characters; look-alike spaces become a normal space. */
export function clean(text: string): string;
/** Like clean, but leaves the given categories alone. */
export function cleanWith(text: string, skip: Record<string, boolean> | null): string;
export function applyClean(text: string, opts?: { skip?: Record<string, boolean> | null; punctuation?: boolean }): string;
/** Split text into plain runs and marks for each hidden character. */
export function visualize(text: string): Segment[];
/** Turn smart quotes, dashes and ellipsis into plain ASCII. */
export function normalizePunctuation(text: string): string;
export interface AiStyleResult {
  /** Counts of typographic punctuation (it is visible, so it is counted, not flagged). */
  punctuation: { emDash: number; enDash: number; minus: number; smartSingle: number; smartDouble: number; ellipsis: number; total: number };
  notable: { cp: number; hex: string; name: string; count: number; note: string }[];
}
export function aiStyle(text: string): AiStyleResult;

export interface HostnameFinding {
  index: number;
  /** The text as written, up to 180 characters. */
  raw: string;
  /** Hostname in Unicode. */
  host: string;
  /** Hostname in punycode: where the link really goes. */
  ascii: string;
  /** What the hostname looks like, with look-alike letters swapped for Latin ones. */
  skeleton: string;
  letters: { cp: number; hex: string; name: string; looksLike: string }[];
}
/** Look-alike letters in Latin words and hostnames that resemble another name. */
export function homoglyphs(text: string): { findings: HomoglyphFinding[]; urls: HostnameFinding[] };
/** Trojan Source review of source text or a unified diff. limit defaults to 30 findings. */
export function reviewCode(text: string, options?: { limit?: number }): ReviewResult;
export function classify(cp: number): { category: Category; action: 'strip' | 'space' } | null;
export function emojiParts(text: string): Record<number, true>;
/** Text hidden in tag characters or variation selectors. */
export function decodeHidden(text: string): { kind: 'tag' | 'selector'; text: string; index: number; length: number }[];
export function nameOf(cp: number): string;
export function hex(cp: number): string;
export const CATEGORIES: Record<string, string>;
/** Version of the detection engine, shared with the Invisibles browser extension. */
export const VERSION: string;

/**
 * Check a file's text line by line. Node entry only (not in ./core).
 * mode: 'code' (default), 'prose' (docs and translations) or 'agent' (AGENTS.md and the like).
 * lines: only these 1-based line numbers, for example the lines a pull request adds.
 * Throws a TypeError when text is not a string.
 */
export function checkText(text: string, options?: { mode?: Mode; lines?: Set<number> }): CheckFinding[];
/** True when the findings should fail a check: any high one, or any at all with strict. */
export function failed(findings: ReviewFinding[], strict?: boolean): boolean;
/** The mode a path gets by default, or from a config's code/prose/agent lists. */
export function modeFor(path: string, config?: { code?: string[]; prose?: string[]; agent?: string[] }): Mode;
