// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isResumeSection, readResumeCard, selectedResumeCard } from "./resume-cards";

/** A trimmed reproduction of LinkedIn's Easy Apply modal markup. */
function renderModal(): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = `
    <div class="jobs-easy-apply-modal" role="dialog">
      <div class="resume-section">
        <h3 class="t-16 t-bold">Resume</h3>
        <div class="jobs-document-upload-redesign-card__container jobs-document-upload-redesign-card__container--selected">
          <h3 class="jobs-document-upload-redesign-card__file-name">selected_cv.pdf</h3>
          <p class="pt1 t-12 t-black--light">58 KB · Last used on 8/3/2026</p>
        </div>
        <div class="jobs-document-upload-redesign-card__container">
          <h3 class="jobs-document-upload-redesign-card__file-name">other_cv.pdf</h3>
          <p class="pt1 t-12 t-black--light">50 KB · Last used on 5/21/2026</p>
        </div>
      </div>
      <div class="cover-letter-section">
        <h3 class="t-16 t-bold">Cover letter</h3>
        <div class="jobs-document-upload-redesign-card__container jobs-document-upload-redesign-card__container--selected">
          <h3 class="jobs-document-upload-redesign-card__file-name">not_a_resume.pdf</h3>
          <p class="pt1 t-12 t-black--light">12 KB · Last used on 1/1/2026</p>
        </div>
      </div>
    </div>
  `;
  document.body.append(root);
  return root;
}

describe("readResumeCard", () => {
  it("reads the filename and approximate size", () => {
    const root = renderModal();
    const card = root.querySelector(".jobs-document-upload-redesign-card__container--selected")!;
    expect(readResumeCard(card)).toEqual({ filename: "selected_cv.pdf", approxSizeBytes: 59392 });
  });

  it("returns null when there is no filename to read", () => {
    const card = document.createElement("div");
    expect(readResumeCard(card)).toBeNull();
  });
});

describe("isResumeSection", () => {
  it("is true for a card under the Resume heading", () => {
    const root = renderModal();
    const card = root.querySelectorAll(".jobs-document-upload-redesign-card__container")[0]!;
    expect(isResumeSection(card)).toBe(true);
  });

  it("is false for a card under the Cover letter heading", () => {
    const root = renderModal();
    const card = root.querySelectorAll(".jobs-document-upload-redesign-card__container")[2]!;
    expect(isResumeSection(card)).toBe(false);
  });
});

describe("selectedResumeCard", () => {
  it("finds the selected card scoped to the Resume section only", () => {
    const root = renderModal();
    expect(selectedResumeCard(root)).toEqual({ filename: "selected_cv.pdf", approxSizeBytes: 59392 });
  });

  it("returns null when there is no modal", () => {
    const root = document.createElement("div");
    expect(selectedResumeCard(root)).toBeNull();
  });

  it("returns null when nothing in the Resume section is selected", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div class="jobs-easy-apply-modal" role="dialog">
        <h3 class="t-16 t-bold">Resume</h3>
        <div class="jobs-document-upload-redesign-card__container">
          <h3 class="jobs-document-upload-redesign-card__file-name">unselected.pdf</h3>
        </div>
      </div>
    `;
    expect(selectedResumeCard(root)).toBeNull();
  });
});
