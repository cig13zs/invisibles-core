// ES module entry. Same functions as the CommonJS entry.
import api from './node.js';

export const {
  scan, clean, cleanWith, applyClean, visualize, normalizePunctuation, aiStyle,
  homoglyphs, reviewCode, classify, emojiParts, decodeHidden, nameOf, hex,
  CATEGORIES, VERSION, checkText, failed, modeFor
} = api;
export default api;
