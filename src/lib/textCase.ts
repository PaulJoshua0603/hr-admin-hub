/** Abbreviations that stay in capitals: "Web Specialist / CMS Specialist", "Admin & HR". */
const KEEP_UPPER = new Set(
  "HR CMS QS IT BIM CAD VA QA QC MEP BGC WA BDO CEO COO CFO UI UX AI PM HSE SEO II III IV".split(" ")
);
const SMALL_WORDS = new Set(["of", "and", "the", "for", "to", "in", "on", "at", "a", "an"]);

/**
 * "PAUL JOSHUA D. CARREON" → "Paul Joshua D. Carreon", "WEB SPECIALIST / CMS SPECIALIST" →
 * "Web Specialist / CMS Specialist": the first letter of each word upper-case, known
 * abbreviations and initials kept in capitals, "of"/"and" left small inside a title.
 */
export function properCase(text: string): string {
  let first = true;
  return (text || "").replace(/[\p{L}\p{N}']+/gu, (word) => {
    const isFirst = first;
    first = false;
    const upper = word.toUpperCase();
    if (KEEP_UPPER.has(upper)) return upper;
    if (/^\p{L}$/u.test(word)) return upper; // middle initial
    const lower = word.toLowerCase();
    if (!isFirst && SMALL_WORDS.has(lower)) return lower;
    return lower.replace(/(^|['])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase());
  });
}
