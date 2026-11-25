/**
 * `htmlToPlainText` — the reader for free text the legacy WYSIWYG left behind.
 *
 * The regexes are what stand between a stored `<p>` and a job board that shows
 * its angle brackets, so each shape the old editor wrote is pinned down here.
 */
import { describe, expect, it } from "vitest";

import { htmlToPlainText } from "./format";

describe("htmlToPlainText", () => {
  it("leaves text with no markup exactly as it is", () => {
    const typed = "Two years with special needs students.\n\n  Indented line.";
    expect(htmlToPlainText(typed)).toBe(typed);
  });

  it("turns paragraphs into blank-line breaks", () => {
    expect(htmlToPlainText("<p>First</p><p>Second</p>")).toBe(
      "First\n\nSecond",
    );
  });

  it("keeps a line break written as <br>", () => {
    expect(htmlToPlainText("<strong>Pay:</strong> $14.00<br>40 per week")).toBe(
      "Pay: $14.00\n40 per week",
    );
  });

  it("decodes the entities the editor wrote", () => {
    expect(htmlToPlainText("<p>Full-time&nbsp;&amp; Contract&#39;s</p>")).toBe(
      "Full-time & Contract's",
    );
  });

  it("keeps the text of a link and drops its markup", () => {
    expect(
      htmlToPlainText('<p><a href="https://superschool.org">Our site</a></p>'),
    ).toBe("Our site");
  });

  it("never leaves more than one blank line between blocks", () => {
    expect(htmlToPlainText("<p>A</p>\n\n<p>B</p>")).toBe("A\n\nB");
  });

  it("has nothing to say about an empty value", () => {
    expect(htmlToPlainText(null)).toBe("");
    expect(htmlToPlainText("")).toBe("");
  });
});
