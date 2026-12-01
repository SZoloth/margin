import { describe, it, expect } from "vitest";
import { Editor, getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  RuleScan,
  getRuleScanState,
  replaceMatches,
  scanDocForRules,
  openRuleCard,
  setRuleScanFocus,
  setRuleScanLit,
  setRuleScanMatches,
} from "../extensions/rule-scan";
import type { WritingRule } from "@/lib/tauri-commands";

const schema = getSchema([StarterKit]);

type JsonDoc = Parameters<typeof schema.nodeFromJSON>[0];

function doc(content: JsonDoc[]) {
  return schema.nodeFromJSON({ type: "doc", content });
}

function p(text: string): JsonDoc {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

function rule(overrides: Partial<WritingRule>): WritingRule {
  return {
    id: "r1",
    writingType: "general",
    category: "kill-words",
    ruleText: "leverage",
    whenToApply: null,
    why: null,
    severity: "must-fix",
    exampleBefore: null,
    exampleAfter: null,
    source: "synthesis",
    signalCount: 2,
    notes: null,
    reviewedAt: null,
    detectionPattern: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe("scanDocForRules", () => {
  it("finds literal kill-words matches", () => {
    const d = doc([p("we should leverage this")]);
    const matches = scanDocForRules(d, [rule({})]);
    expect(matches).toHaveLength(1);
    expect(matches[0]!.ruleText).toBe("leverage");
    // "leverage" starts at char offset 12 inside the paragraph → pos 13
    expect(d.textBetween(matches[0]!.from, matches[0]!.to)).toBe("leverage");
  });

  it("skips rule patterns that backtrack catastrophically instead of freezing", () => {
    const d = doc([p(`${"a".repeat(30)}!`)]);
    const started = performance.now();
    const matches = scanDocForRules(d, [
      rule({ id: "nested", detectionPattern: "(a+)+$", category: "tone" }),
      rule({ id: "star", category: "ai-slop", exampleBefore: "(?:a*)*b" }),
      rule({ id: "plain", detectionPattern: "a{3}!", category: "tone" }),
    ]);
    expect(performance.now() - started).toBeLessThan(250);
    expect(matches.map((m) => m.ruleId)).toEqual(["plain"]);
  });

  it("finds detection_pattern regex matches", () => {
    const d = doc([p("it was very quickly done")]);
    const matches = scanDocForRules(d, [
      rule({ detectionPattern: "\\bvery\\b", category: "tone" }),
    ]);
    expect(matches).toHaveLength(1);
    expect(d.textBetween(matches[0]!.from, matches[0]!.to)).toBe("very");
  });

  it("excludes unreviewed synthesis candidates", () => {
    const d = doc([p("we should leverage this")]);
    const matches = scanDocForRules(d, [rule({ source: "synthesis-candidate", reviewedAt: null })]);
    expect(matches).toHaveLength(0);
  });

  it("includes reviewed candidates", () => {
    const d = doc([p("we should leverage this")]);
    const matches = scanDocForRules(d, [rule({ source: "synthesis-candidate", reviewedAt: 123 })]);
    expect(matches).toHaveLength(1);
  });

  it("excludes non-general writing types", () => {
    const d = doc([p("we should leverage this")]);
    const matches = scanDocForRules(d, [rule({ writingType: "email" })]);
    expect(matches).toHaveLength(0);
  });

  it("skips matches inside code blocks", () => {
    const d = doc([
      { type: "codeBlock", content: [{ type: "text", text: "leverage()" }] },
      p("leverage this"),
    ]);
    const matches = scanDocForRules(d, [rule({})]);
    expect(matches).toHaveLength(1);
    expect(d.textBetween(matches[0]!.from, matches[0]!.to)).toBe("leverage");
  });

  it("matches auto-synthesized example_before literally", () => {
    const d = doc([p("in order to ship this")]);
    const matches = scanDocForRules(d, [
      rule({ category: "auto-synthesized", exampleBefore: "in order to", exampleAfter: "to" }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]!.suggestion).toBe("to");
  });

  it("tolerates invalid regexes", () => {
    const d = doc([p("hello")]);
    const matches = scanDocForRules(d, [rule({ detectionPattern: "([", category: "tone" })]);
    expect(matches).toHaveLength(0);
  });
});

describe("RuleScan flash", () => {
  it("can flash one match", async () => {
    const { Editor } = await import("@tiptap/core");
    const { RuleScan, setRuleScanMatches, setRuleScanFlash } = await import(
      "../extensions/rule-scan"
    );
    const editor = new Editor({
      extensions: [StarterKit, RuleScan],
      content: "<p>leverage once</p><p>and leverage twice</p>",
    });
    const rules = [rule({ id: "new" })];
    const matches = scanDocForRules(editor.state.doc, rules);
    editor.view.dispatch(setRuleScanMatches(editor.state.tr, matches));
    expect(editor.view.dom.querySelectorAll(".rule-violation")).toHaveLength(2);

    editor.view.dispatch(setRuleScanFlash(editor.state.tr, matches[1]!));
    const after = [...editor.view.dom.querySelectorAll(".rule-violation")] as HTMLElement[];
    expect(after[1]!.hasAttribute("data-flash")).toBe(true);
    expect(after[0]!.hasAttribute("data-flash")).toBe(false);
    editor.destroy();
  });
});

describe("RuleScan lit", () => {
  function scanned() {
    const editor = new Editor({
      extensions: [StarterKit, RuleScan],
      content: "<p>leverage once</p><p>and leverage twice</p>",
    });
    const matches = scanDocForRules(editor.state.doc, [rule({})]);
    editor.view.dispatch(setRuleScanMatches(editor.state.tr, matches));
    return { editor, matches };
  }

  it("lights the match whose margin entry is hovered, and clears it", () => {
    const { editor, matches } = scanned();
    editor.view.dispatch(setRuleScanLit(editor.state.tr, matches[1]!));
    const spans = [...editor.view.dom.querySelectorAll(".rule-violation")] as HTMLElement[];
    expect(spans[1]!.hasAttribute("data-lit")).toBe(true);
    expect(spans[0]!.hasAttribute("data-lit")).toBe(false);

    editor.view.dispatch(setRuleScanLit(editor.state.tr, null));
    expect(editor.view.dom.querySelector("[data-lit]")).toBeNull();
    editor.destroy();
  });

  it("opens the card for a match by range, and ignores a range the document no longer has", () => {
    const { editor, matches } = scanned();
    const seen: { ruleId: string; from: number; to: number; matched: string; allRanges: unknown[] }[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener("margin:rule-violation", listen);

    openRuleCard(editor.view, null, matches[1]!);
    openRuleCard(editor.view, null, { ruleId: "r1", from: 900, to: 909 });
    window.removeEventListener("margin:rule-violation", listen);

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ ruleId: "r1", from: matches[1]!.from, to: matches[1]!.to, matched: "leverage" });
    expect(seen[0]!.allRanges).toHaveLength(2);
    expect(getRuleScanState(editor.state)!.open).toEqual({ from: matches[1]!.from, to: matches[1]!.to });
    editor.destroy();
  });

  it("replaces only the matches the callback accepts, in one undo step", () => {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: "<p>leverage and delve</p>" });
    const scan = (d: Parameters<typeof scanDocForRules>[0]) =>
      scanDocForRules(d, [rule({}), rule({ id: "r2", ruleText: "delve" })]);
    const count = replaceMatches(editor, scan, (m) => (m.ruleId === "r2" ? "dig" : null));
    expect(count).toBe(1);
    expect(editor.getText()).toBe("leverage and dig");
    expect(replaceMatches(editor, scan, () => null)).toBe(0);
    editor.destroy();
  });

  it("skips a match that overlaps an earlier one, and does not mangle the text", () => {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: "<p>ripe mango remains.</p>" });
    const scan = (d: Parameters<typeof scanDocForRules>[0]) =>
      scanDocForRules(d, [rule({ id: "a", ruleText: "ripe mango" }), rule({ id: "b", ruleText: "mango" })]);
    const count = replaceMatches(editor, scan, (m) => (m.ruleId === "a" ? "fruit" : "apple"));
    expect(count).toBe(1);
    expect(editor.getText()).toBe("fruit remains.");
    editor.destroy();
  });

  it("does nothing in a read-only editor", () => {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: "<p>leverage</p>", editable: false });
    expect(replaceMatches(editor, (d) => scanDocForRules(d, [rule({})]), () => "use")).toBe(0);
    expect(editor.getText()).toBe("leverage");
    editor.destroy();
  });

  it("undoes the replacements without undoing the typing before them", () => {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: "<p>leverag</p>" });
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, "e");
    replaceMatches(editor, (d) => scanDocForRules(d, [rule({})]), () => "use");
    expect(editor.getText()).toBe("use");
    editor.commands.undo();
    expect(editor.getText()).toBe("leverage");
    editor.destroy();
  });

  it("keeps typing right after the replacements as a separate undo step", () => {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: "<p>leverage</p>" });
    replaceMatches(editor, (d) => scanDocForRules(d, [rule({})]), () => "use");
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
    editor.commands.undo();
    expect(editor.getText()).toBe("use");
    editor.commands.undo();
    expect(editor.getText()).toBe("leverage");
    editor.destroy();
  });

  it("marks the catch the keyboard stepped to, and lets go", () => {
    const { editor, matches } = scanned();
    editor.view.dispatch(setRuleScanFocus(editor.state.tr, matches[0]!));
    const spans = [...editor.view.dom.querySelectorAll(".rule-violation")] as HTMLElement[];
    expect(spans[0]!.hasAttribute("data-focus")).toBe(true);
    expect(getRuleScanState(editor.state)!.focus).toEqual({ from: matches[0]!.from, to: matches[0]!.to });
    editor.view.dispatch(setRuleScanFocus(editor.state.tr, null));
    expect(editor.view.dom.querySelector("[data-focus]")).toBeNull();
    editor.destroy();
  });

  it("exposes the matches the margin lays out", () => {
    const { editor, matches } = scanned();
    expect(getRuleScanState(editor.state)!.matches).toEqual(matches);
    editor.destroy();
  });
});

describe("rule matches after an edit, before the next scan", () => {
  function editorWithMatches(html: string) {
    const editor = new Editor({ extensions: [StarterKit, RuleScan], content: html });
    const tr = setRuleScanMatches(editor.state.tr, scanDocForRules(editor.state.doc, [rule({})]));
    editor.view.dispatch(tr);
    return editor;
  }

  it("a click reports the ranges where the matches now sit", () => {
    const editor = editorWithMatches("<p>leverage once and leverage twice</p>");
    editor.view.dispatch(editor.state.tr.insertText("We now ", 1));

    let detail: { allRanges: { from: number; to: number }[] } | null = null;
    const onViolation = (e: Event) => {
      detail = (e as CustomEvent).detail;
    };
    window.addEventListener("margin:rule-violation", onViolation);
    const span = editor.view.dom.querySelector(".rule-violation") as HTMLElement;
    const pos = editor.view.posAtDOM(span, 0);
    editor.view.someProp("handleClick", (f) =>
      f(editor.view, pos, { target: span } as unknown as MouseEvent),
    );
    window.removeEventListener("margin:rule-violation", onViolation);

    expect(detail).not.toBeNull();
    const texts = detail!.allRanges.map((r) => editor.state.doc.textBetween(r.from, r.to));
    expect(texts).toEqual(["leverage", "leverage"]);
    editor.destroy();
  });

  it("a click on the second of two adjacent matches opens the second", () => {
    const editor = editorWithMatches("<p>leverageleverage</p>");
    const spans = [...editor.view.dom.querySelectorAll(".rule-violation")] as HTMLElement[];
    const seen: { from: number }[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener("margin:rule-violation", listen);
    const boundary = editor.view.posAtDOM(spans[1]!, 0);
    editor.view.someProp("handleClick", (f) => f(editor.view, boundary, { target: spans[1] } as unknown as MouseEvent));
    window.removeEventListener("margin:rule-violation", listen);
    expect(seen[0]!.from).toBe(boundary);
    editor.destroy();
  });

  it("drops a match whose text was retyped to something of the same length", () => {
    const editor = editorWithMatches("<p>leverage once and leverage twice</p>");
    // "leverage" -> "evaluate": same length, no longer the flagged word.
    editor.view.dispatch(editor.state.tr.insertText("evaluate", 1, 9));
    const left = getRuleScanState(editor.state)!.matches.map((m) => editor.state.doc.textBetween(m.from, m.to));
    expect(left).toEqual(["leverage"]);
    expect(editor.view.dom.querySelectorAll(".rule-violation")).toHaveLength(1);
    editor.destroy();
  });

  it("Replace All rewrites only the rule's current matches", () => {
    const editor = editorWithMatches("<p>leverage once and leverage twice</p>");
    editor.view.dispatch(editor.state.tr.insertText("Do not touch ", 1));

    const count = replaceMatches(
      editor,
      (d) => scanDocForRules(d, [rule({})]),
      (m) => (m.ruleId === "r1" ? "use" : null),
    );

    expect(count).toBe(2);
    expect(editor.getText()).toBe("Do not touch use once and use twice");
    editor.destroy();
  });
});
