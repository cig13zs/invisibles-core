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
  column: number;
  severity: 'high' | 'medium';
  kind: string;
  hex: string;
  name: string;
  message: string;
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
export function aiStyle(text: string): { punctuation: unknown[]; notable: unknown[] };
/** Look-alike letters in Latin words and hostnames that resemble another name. */
export function homoglyphs(text: string): { findings: HomoglyphFinding[]; urls: unknown[] };
/** Trojan Source review of source text or a unified diff. */
export function reviewCode(text: string): ReviewResult;
export function classify(cp: number): { category: Category; action: 'strip' | 'space' } | null;
export function emojiParts(text: string): Record<number, true>;
/** Text hidden in tag characters or variation selectors. */
export function decodeHidden(text: string): { kind: 'tag' | 'selector'; text: string; index: number; length: number }[];
export function nameOf(cp: number): string;
export function hex(cp: number): string;
export const CATEGORIES: Record<string, string>;
/** Version of the detection engine, shared with the Invisibles browser extension. */
export const VERSION: string;
