import { describe, expect, it } from "vitest";
import { isAcceptedCoverLetterFile, looksLikeCoverLetterField, matchedPhrase } from "./keywords";

describe("looksLikeCoverLetterField", () => {
  it("matches on the label", () => {
    expect(looksLikeCoverLetterField({ label: "Cover letter" })).toBe(true);
  });

  it("matches on a placeholder regardless of case and spacing", () => {
    expect(looksLikeCoverLetterField({ placeholder: "  Why  do   you WANT this role?  " })).toBe(true);
  });

  it("matches on the field name attribute", () => {
    expect(looksLikeCoverLetterField({ name: "covering-letter-body" })).toBe(true);
  });

  it("matches a heading rendered above the textarea", () => {
    expect(looksLikeCoverLetterField({ headingAbove: "Message to hiring manager" })).toBe(true);
  });

  it("ignores an unrelated field", () => {
    expect(looksLikeCoverLetterField({ label: "Years of experience with Go" })).toBe(false);
  });

  it("ignores a field with no context at all", () => {
    expect(looksLikeCoverLetterField({})).toBe(false);
    expect(looksLikeCoverLetterField({ label: "", placeholder: null })).toBe(false);
  });

  it("lets an exclusion beat a match", () => {
    expect(looksLikeCoverLetterField({ label: "Additional information", name: "salary_expectation" })).toBe(
      false,
    );
  });

  it("still matches a plain additional information box", () => {
    expect(looksLikeCoverLetterField({ label: "Additional information" })).toBe(true);
  });
});

describe("matchedPhrase", () => {
  it("names the phrase that fired", () => {
    expect(matchedPhrase({ label: "Motivation" })).toBe("motivation");
  });

  it("is null when nothing matched", () => {
    expect(matchedPhrase({ label: "Postcode" })).toBeNull();
  });
});

describe("isAcceptedCoverLetterFile", () => {
  it.each(["letter.pdf", "Letter.PDF", "letter.docx", "letter.doc"])("accepts %s", (name) => {
    expect(isAcceptedCoverLetterFile(name)).toBe(true);
  });

  it.each(["letter.txt", "letter.pages", "letter.pdf.exe", "letter"])("rejects %s", (name) => {
    expect(isAcceptedCoverLetterFile(name)).toBe(false);
  });
});
