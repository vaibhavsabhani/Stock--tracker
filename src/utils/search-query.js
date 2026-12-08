/**
 * Search Query Utilities
 * Cleans noisy user input before it is sent to live provider search.
 */

/**
 * Cleans and sanitizes raw search queries (removes markdown links, URLs, citations, emojis, extra punctuation)
 *
 * @param {string} raw
 * @returns {string}
 */
export function cleanSearchQuery(raw) {
  if (!raw || typeof raw !== "string") return "";
  let str = raw;

  // Step 1: Remove URLs in parentheses: (https://...) or (http://...)
  str = str.replace(/\(https?:\/\/[^)]+\)/gi, " ");

  // Step 2: Remove standalone URLs: https://...
  str = str.replace(/https?:\/\/\S+/gi, " ");

  // Step 3: Remove numeric references: [[1]], [1], [[2]], etc.
  str = str.replace(/\[\s*\[?\s*\d+\s*\]?\s*\]/g, " ");

  // Step 4: Remove remaining bracket characters [ and ]
  str = str.replace(/[\[\]]/g, " ");

  // Step 5: Remove emojis & symbols, keep unicode letters, numbers, spaces, &, -, ^, .
  str = str.replace(/[^\p{L}\p{N}\s^&.-]/gu, " ");

  // Step 6: Collapse whitespace
  str = str.replace(/\s+/g, " ").trim();

  // Step 7: Strip leading/trailing punctuation (. , -)
  str = str.replace(/^[.\s,-]+|[.\s,-]+$/g, "").trim();

  return str;
}
