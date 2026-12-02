import { describe, it, expect } from "vitest";
import { readableTitle } from "../readable-title";

describe("readableTitle", () => {
  it("drops the extension and turns dashes and underscores into spaces", () => {
    expect(readableTitle("holiday-sale_plan.md")).toBe("Holiday sale plan");
  });

  it("drops a leading date", () => {
    expect(readableTitle("2026-11-11-launch-timeline.md")).toBe("Launch timeline");
    expect(readableTitle("2026-11-24_priya-reply.md")).toBe("Priya reply");
  });

  it("keeps a date that is not a prefix", () => {
    expect(readableTitle("plan-2026-11-11.md")).toBe("Plan 2026 11 11");
  });

  it("lowers shouted words longer than three letters", () => {
    expect(readableTitle("LISTING.md")).toBe("Listing");
    expect(readableTitle("BRIEF-onboarding.md")).toBe("Brief onboarding");
  });

  it("keeps short caps as written", () => {
    expect(readableTitle("UI-audit.md")).toBe("UI audit");
    expect(readableTitle("PR-notes.md")).toBe("PR notes");
  });

  it("capitalizes the first letter only", () => {
    expect(readableTitle("essay-draft.md")).toBe("Essay draft");
  });

  it("keeps words the writer cased on purpose", () => {
    expect(readableTitle("Notes on TypeScript.md")).toBe("Notes on TypeScript");
  });

  it("leaves a title with no file name pattern alone", () => {
    expect(readableTitle("Welcome to Margin")).toBe("Welcome to Margin");
  });

  it("drops every extension the file layer opens", () => {
    expect(readableTitle("launch-plan.mdown")).toBe("Launch plan");
    expect(readableTitle("launch-plan.mkd")).toBe("Launch plan");
  });

  it("only drops known text extensions", () => {
    expect(readableTitle("report-v1.2")).toBe("Report v1.2");
  });

  it("keeps an article's own title", () => {
    expect(readableTitle("The State-of-the-Art in AI_ML", "keep-local")).toBe("The State-of-the-Art in AI_ML");
  });

  it("falls back to Untitled", () => {
    expect(readableTitle("")).toBe("Untitled");
    expect(readableTitle(null)).toBe("Untitled");
    expect(readableTitle(".md")).toBe("Untitled");
  });
});
