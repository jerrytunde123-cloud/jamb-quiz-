import type { PublicPassage } from "@/lib/types";
import { RichText } from "./RichText";

/**
 * The stimulus a comprehension or cloze question is read against.
 *
 * It sits above the stem because the stem refers back to it ("according to
 * the passage"), and it scrolls on its own: a passage is a page of text,
 * while the question is one line.
 */
export function Passage({ passage }: { passage: PublicPassage }) {
  const heading = [passage.kind, passage.title].filter(Boolean).join(" — ");
  return (
    <div className="passage-block">
      {heading && <p className="passage-head">{heading}</p>}
      {passage.author && <p className="passage-author">{passage.author}</p>}
      <div className="passage-text">
        <RichText text={passage.text} marks={passage.inline} />
      </div>
    </div>
  );
}
