/** Client-safe display helpers for subject slugs used in rankings. */

const MINOR_WORDS = new Set(["of", "in", "and", "the", "for", "to", "a", "an"]);

/** Turn a slug like `use-of-english` into `Use of English`. */
export function subjectNameFromSlug(slug: string): string {
  const cleaned = String(slug || "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!cleaned) return "Subject";
  return cleaned
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && MINOR_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}
