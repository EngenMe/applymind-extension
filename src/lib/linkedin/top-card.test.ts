// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readCompanyNameFromAria, readDescriptionFromTestId, readTitleFromJobLink } from "./top-card";

describe("readCompanyNameFromAria", () => {
  it("reads the company name from the real markup shape", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <a href="https://www.linkedin.com/company/sqli/life/">
        <div aria-label="Company, SQLI.">
          <img alt="Company logo for, SQLI.">
          <p><a href="https://www.linkedin.com/company/sqli/life/">SQLI</a></p>
        </div>
      </a>
    `;
    expect(readCompanyNameFromAria(root)).toBe("SQLI");
  });

  it("handles a company name with no trailing period", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div aria-label="Company, Acme Corp"></div>`;
    expect(readCompanyNameFromAria(root)).toBe("Acme Corp");
  });

  it("returns null when no matching aria-label exists", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div aria-label="Verified job"></div>`;
    expect(readCompanyNameFromAria(root)).toBeNull();
  });
});

describe("readTitleFromJobLink", () => {
  // A trimmed reproduction of the actual title markup, including the
  // "Verified job" badge link that sits right next to it.
  const titleMarkup = `
    <p>
      <a href="https://www.linkedin.com/jobs/view/4314993223/?trackingId=x&refId=y">ICD Fullstack ReactJs/NodeJs (Rabat/Casablanca)</a>
      <a href="#"><span role="img" aria-label="Verified job">badge</span></a>
    </p>
  `;

  it("reads the title from the link pointing at the current job id", () => {
    const root = document.createElement("div");
    root.innerHTML = titleMarkup;
    expect(readTitleFromJobLink("4314993223", root)).toBe("ICD Fullstack ReactJs/NodeJs (Rabat/Casablanca)");
  });

  it("skips the Easy Apply link even though it points at the same job id", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      ${titleMarkup}
      <a href="https://www.linkedin.com/jobs/view/4314993223/apply/?openSDUIApplyFlow=true">Easy Apply</a>
    `;
    expect(readTitleFromJobLink("4314993223", root)).toBe("ICD Fullstack ReactJs/NodeJs (Rabat/Casablanca)");
  });

  it("does not pick up a title from a different job id on the same page", () => {
    const root = document.createElement("div");
    root.innerHTML = `<a href="https://www.linkedin.com/jobs/view/9999999999/">Unrelated Role</a>`;
    expect(readTitleFromJobLink("4314993223", root)).toBeNull();
  });

  it("returns null without a job id", () => {
    const root = document.createElement("div");
    root.innerHTML = titleMarkup;
    expect(readTitleFromJobLink(null, root)).toBeNull();
  });
});

describe("readDescriptionFromTestId", () => {
  it("reads and collapses whitespace from the real markup shape", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-testid="expandable-text-box">
        <p><strong>Notre mission</strong> depuis 30 ans ?<br><br></p>
        <p>Deuxième paragraphe.</p>
      </div>
    `;
    expect(readDescriptionFromTestId(root)).toBe("Notre mission depuis 30 ans ? Deuxième paragraphe.");
  });

  it("returns null when the test id is not present", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div>no description here</div>`;
    expect(readDescriptionFromTestId(root)).toBeNull();
  });

  it("returns null for an empty block rather than an empty string silently", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div data-testid="expandable-text-box">   </div>`;
    expect(readDescriptionFromTestId(root)).toBeNull();
  });
});
