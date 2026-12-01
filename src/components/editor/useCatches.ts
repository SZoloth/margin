import { useCallback, useEffect, type MutableRefObject } from "react";
import type { Editor } from "@tiptap/core";
import type { MarginMode } from "@/lib/margin-mode";
import { nextCatch, type CatchRange } from "@/lib/catch-navigation";
import { preserveCase } from "@/lib/preserve-case";
import type { WritingRule } from "@/lib/tauri-commands";
import {
  getRuleScanState,
  replaceMatches,
  setRuleScanFocus,
  setRuleScanMatches,
} from "./extensions/rule-scan";
import { isTellRuleId, scanDocForMatches } from "./extensions/tells-scan";

interface UseCatchesOptions {
  editor: Editor | null;
  rulesRef: MutableRefObject<WritingRule[]>;
  aiTellsRef: MutableRefObject<boolean>;
  marginMode: MarginMode;
  setMarginMode: (mode: MarginMode) => void;
}

/**
 * Applying and stepping through rule catches. One apply path serves the rule
 * card, ⌘⏎ and ⌘⌥⏎. A tell's fix is advice ("cut it"), not replacement text,
 * so tells are never applied.
 */
export function useCatches({ editor, rulesRef, aiTellsRef, marginMode, setMarginMode }: UseCatchesOptions) {
  const scan = useCallback(
    (doc: Parameters<typeof scanDocForMatches>[0]) => scanDocForMatches(doc, rulesRef.current, { aiTells: aiTellsRef.current }),
    [rulesRef, aiTellsRef],
  );

  const rescan = useCallback(
    (ed: Editor) => {
      const tr = setRuleScanMatches(ed.state.tr, scan(ed.state.doc));
      tr.setMeta("addToHistory", false);
      ed.view.dispatch(tr);
    },
    [scan],
  );

  const setFocus = useCallback((ed: Editor, range: CatchRange | null) => {
    const tr = setRuleScanFocus(ed.state.tr, range);
    tr.setMeta("addToHistory", false);
    ed.view.dispatch(tr);
  }, []);

  /** The card's "replace all" for one rule: every current match, in one undo step. */
  const applyRule = useCallback(
    (ruleId: string, replacement: string) => {
      if (!editor || editor.isDestroyed) return;
      replaceMatches(editor, scan, (m, current) => (m.ruleId === ruleId ? preserveCase(current, replacement) : null));
      rescan(editor);
    },
    [editor, scan, rescan],
  );

  /** Replace flagged text if it still sits at [from, to). Returns the inserted length, or null if nothing changed. */
  const applyFix = useCallback(
    (from: number, to: number, matched: string, replacement: string): number | null => {
      if (!editor || editor.isDestroyed || !editor.isEditable) return null;
      if (editor.state.doc.textBetween(from, to, "", "") !== matched) return null;
      const fixed = preserveCase(matched, replacement);
      editor.chain().focus().insertContentAt({ from, to }, fixed).run();
      rescan(editor);
      return fixed.length;
    },
    [editor, rescan],
  );

  const step = useCallback(
    (dir: 1 | -1): boolean => {
      if (!editor || editor.isDestroyed) return false;
      const state = getRuleScanState(editor.state);
      if (!state || state.matches.length === 0) return false;
      // Stepping to a catch the margin is not showing would leave it unexplained.
      if (marginMode !== "all") setMarginMode("all");
      const target = nextCatch(state.matches, state.focus, dir, editor.state.selection.head);
      if (!target) return false;
      setFocus(editor, target);
      const scroller = document.querySelector<HTMLElement>("[data-scroll-container]");
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const at = editor.view.coordsAtPos(target.from, 1);
        if (at.top < box.top + 96 || at.bottom > box.bottom - 48) {
          scroller.scrollTo({ top: scroller.scrollTop + (at.top - box.top) - box.height / 2, behavior: "auto" });
        }
      }
      return true;
    },
    [editor, marginMode, setMarginMode, setFocus],
  );

  const acceptFocused = useCallback((): boolean => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return false;
    const state = getRuleScanState(editor.state);
    const focus = state?.focus;
    // Two rules can flag one passage: take the first that has a replacement to offer.
    const match = focus
      ? state.matches.find(
          (m) => m.from === focus.from && m.to === focus.to && !isTellRuleId(m.ruleId) && m.suggestion?.trim(),
        )
      : undefined;
    const replacement = match?.suggestion?.trim();
    if (!match || !replacement) return false;
    const matched = editor.state.doc.textBetween(match.from, match.to, "", "");
    const inserted = applyFix(match.from, match.to, matched, replacement);
    if (inserted === null) return true;
    // On to the next catch after the replacement, or back to the first.
    const rest = [...(getRuleScanState(editor.state)?.matches ?? [])].sort((a, b) => a.from - b.from);
    const after = match.from + inserted;
    setFocus(editor, rest.find((m) => m.from >= after) ?? rest.find((m) => m.to <= match.from) ?? null);
    return true;
  }, [editor, applyFix, setFocus]);

  const acceptAll = useCallback((): boolean => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return false;
    const replaced = replaceMatches(editor, scan, (m, current) => {
      const replacement = m.suggestion?.trim();
      return !replacement || isTellRuleId(m.ruleId) ? null : preserveCase(current, replacement);
    });
    if (replaced === 0) return false;
    rescan(editor);
    setFocus(editor, null);
    return true;
  }, [editor, scan, rescan, setFocus]);

  // Clicking into the text lets go of the keyboard's catch.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const release = () => {
      if (getRuleScanState(editor.state)?.focus) setFocus(editor, null);
    };
    dom.addEventListener("mousedown", release);
    return () => dom.removeEventListener("mousedown", release);
  }, [editor, setFocus]);

  return { applyFix, applyRule, step, acceptFocused, acceptAll };
}
