import { describe, it, expect, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "tiptap-markdown";
import { RuleScan, getRuleScanState, openRuleCard, scanDocForRules, setRuleScanMatches } from "../extensions/rule-scan";
import { useCatches } from "../useCatches";
import type { WritingRule } from "@/lib/tauri-commands";

function rule(overrides: Partial<WritingRule> = {}): WritingRule {
  return {
    id: "r1",
    writingType: "general",
    category: "kill-words",
    ruleText: "leverage",
    whenToApply: null,
    why: null,
    severity: "must-fix",
    exampleBefore: null,
    exampleAfter: "use",
    source: "synthesis",
    signalCount: 2,
    notes: null,
    reviewedAt: null,
    detectionPattern: "\\bleverage\\b",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function setup(html: string, rules: WritingRule[]) {
  editor = new Editor({ extensions: [StarterKit, Markdown, RuleScan], content: html });
  editor.view.dispatch(setRuleScanMatches(editor.state.tr, scanDocForRules(editor.state.doc, rules)));
  const { result } = renderHook(() =>
    useCatches({
      editor,
      rulesRef: { current: rules },
      aiTellsRef: { current: false },
      marginMode: "all",
      setMarginMode: () => {},
    }),
  );
  return { ed: editor, catches: result.current };
}

describe("useCatches", () => {
  it("does not replace a focused catch that stopped matching before the rescan", () => {
    const { ed, catches } = setup("<p>we leverage it</p>", [rule()]);
    expect(catches.step(1)).toBe(true);
    const focus = getRuleScanState(ed.state)!.focus!;
    // Typing right before the word: the stale match still covers "leverage", but "xleverage" breaks no rule.
    ed.view.dispatch(ed.state.tr.insertText("x", focus.from));
    catches.acceptFocused();
    expect(ed.state.doc.textContent).toBe("we xleverage it");
  });

  it("keeps the keyboard on a catch when typing right after it", () => {
    const { ed, catches } = setup("<p>we leverage it</p>", [rule()]);
    catches.step(1);
    const focus = getRuleScanState(ed.state)!.focus!;
    ed.view.dispatch(ed.state.tr.insertText("!", focus.to));
    expect(getRuleScanState(ed.state)!.focus).toEqual({ from: focus.from, to: focus.to });
  });

  it("inserts a suggestion as plain text, and moves on to the next catch", () => {
    const { ed, catches } = setup("<p>Use leverage leverage.</p>", [rule({ exampleAfter: "**use**" })]);
    catches.step(1);
    expect(catches.acceptFocused()).toBe(true);
    const next = getRuleScanState(ed.state)!.focus;
    expect(next).not.toBeNull();
    expect(ed.state.doc.textBetween(next!.from, next!.to)).toBe("leverage");
  });

  it("the card replaces its own catch after an identical one is typed before it", () => {
    const { ed, catches } = setup("<p>leverage existing method</p>", [rule()]);
    const m = getRuleScanState(ed.state)!.matches[0]!;
    openRuleCard(ed.view, null, { ...m, ruleId: "r1" });
    ed.view.dispatch(ed.state.tr.insertText("leverage new method and ", m.from));
    catches.applyOpen("r1", "use");
    expect(ed.state.doc.textContent).toBe("leverage new method and use existing method");
  });

  it("the card changes nothing once its catch is deleted", () => {
    const { ed, catches } = setup("<p>intro</p><p>we leverage it</p>", [rule()]);
    const m = getRuleScanState(ed.state)!.matches[0]!;
    openRuleCard(ed.view, null, { ...m, ruleId: "r1" });
    ed.view.dispatch(ed.state.tr.delete(m.from - 3, m.to));
    expect(() => catches.applyOpen("r1", "use")).not.toThrow();
    expect(ed.state.doc.textContent).not.toContain("use");
  });

  it("leaves ⌘⏎ to the editor on a catch that offers no replacement", () => {
    const { catches } = setup("<p>we leverage it</p>", [rule({ exampleAfter: null })]);
    catches.step(1);
    expect(catches.acceptFocused()).toBe(false);
  });

  it("applies a second rule on the same passage when the first went stale", () => {
    const whole = rule();
    const inner = rule({ id: "r2", detectionPattern: "leverage", exampleAfter: "use" });
    const { ed, catches } = setup("<p>we leverage it</p>", [whole, inner]);
    catches.step(1);
    const focus = getRuleScanState(ed.state)!.focus!;
    ed.view.dispatch(ed.state.tr.insertText("x", focus.from));
    // The stale focus is the whole-word match; only the substring rule still flags "leverage".
    expect(catches.acceptFocused()).toBe(true);
    expect(ed.state.doc.textContent).toBe("we xuse it");
  });

  it("lets go of the keyboard's catch when a rescan drops it", () => {
    const { ed, catches } = setup("<p>leverage and leverage</p>", [rule()]);
    catches.step(1);
    ed.view.dispatch(setRuleScanMatches(ed.state.tr, getRuleScanState(ed.state)!.matches.slice(1)));
    expect(getRuleScanState(ed.state)!.focus).toBeNull();
  });

  it("accept-all keeps each replacement's own formatting, whatever the caret carries", () => {
    const { ed, catches } = setup("<p><strong>leverage</strong> and leverage</p>", [rule()]);
    ed.commands.setTextSelection(3);
    ed.commands.toggleItalic();
    expect(catches.acceptAll()).toBe(true);
    expect(ed.getHTML()).toBe("<p><strong>use</strong> and use</p>");
  });

  it("keeps the whitespace a replacement was written with", () => {
    const { ed, catches } = setup("<p>foo::bar</p>", [rule({ ruleText: "::", detectionPattern: "::", exampleAfter: " - " })]);
    expect(catches.acceptAll()).toBe(true);
    expect(ed.state.doc.textContent).toBe("foo - bar");
  });

  it("accepts a whitespace or indented suggestion as the same text from both paths", () => {
    const space = rule({ ruleText: "::", detectionPattern: "::", exampleAfter: "    x" });
    const one = setup("<p>foo::bar</p>", [space]);
    one.catches.step(1);
    one.catches.acceptFocused();
    expect(one.ed.state.doc.childCount).toBe(1);
    expect(one.ed.state.doc.textContent).toBe("foo    xbar");
  });

  it("leaves the caret after the replacement", () => {
    const { ed, catches } = setup("<p>we leverage it</p><p>elsewhere</p>", [rule()]);
    catches.step(1);
    ed.commands.setTextSelection(ed.state.doc.content.size - 2);
    catches.acceptFocused();
    expect(ed.state.doc.textBetween(ed.state.selection.from - 3, ed.state.selection.from)).toBe("use");
  });
});

describe("useCatches while another document loads", () => {
  it("applies nothing once the editor is locked", () => {
    const { ed, catches } = setup("<p>we leverage it</p>", [rule()]);
    catches.step(1);
    ed.setEditable(false, false);
    expect(catches.acceptFocused()).toBe(false);
    expect(catches.acceptAll()).toBe(false);
    catches.applyRule("r1", "use");
    expect(ed.state.doc.textContent).toBe("we leverage it");
  });
});
