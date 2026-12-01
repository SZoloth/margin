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

  /**
   * Replace [from, to) only if a fresh scan still flags it for this rule: the
   * mapped matches lag a keystroke behind the debounced scan. Returns the
   * document position where the replacement ends, or null if nothing changed.
   */
  const applyFix = useCallback(
    (from: number, to: number, ruleId: string, replacement: string): number | null => {
      if (!editor || editor.isDestroyed || !editor.isEditable) return null;
      if (!scan(editor.state.doc).some((m) => m.ruleId === ruleId && m.from === from && m.to === to)) {
        rescan(editor);
        return null;
      }
      const before = editor.state.doc.content.size;
      editor.chain().focus().insertContentAt({ from, to }, preserveCase(editor.state.doc.textBetween(from, to, "", ""), replacement)).run();
      const end = to + (editor.state.doc.content.size - before);
      rescan(editor);
      return end;
    },
    [editor, scan, rescan],
  );

  /** The card's Replace: its catch as edits since it opened have moved it, or nothing if they broke it. */
  const applyOpen = useCallback(
    (ruleId: string, replacement: string): void => {
      const open = editor && !editor.isDestroyed ? getRuleScanState(editor.state)?.open : null;
      if (open) applyFix(open.from, open.to, ruleId, replacement);
    },
    [editor, applyFix],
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
    const focus = getRuleScanState(editor.state)?.focus;
    if (!focus) return false;
    const here = scan(editor.state.doc).filter((m) => m.from === focus.from && m.to === focus.to);
    // The focused catch went stale: refresh, and keep ⌘⏎ from turning into a line break.
    if (here.length === 0) {
      rescan(editor);
      return true;
    }
    // Two rules can flag one passage: take the first with a replacement. Advice-only catches leave ⌘⏎ to the editor.
    const match = here.find((m) => !isTellRuleId(m.ruleId) && m.suggestion?.trim());
    const replacement = match?.suggestion?.trim();
    if (!match || !replacement) return false;
    const after = applyFix(match.from, match.to, match.ruleId, replacement);
    if (after === null) {
      setFocus(editor, null);
      return true;
    }
    // On to the next catch after the replacement, or back to the first.
    const rest = [...(getRuleScanState(editor.state)?.matches ?? [])].sort((a, b) => a.from - b.from);
    setFocus(editor, rest.find((m) => m.from >= after) ?? rest.find((m) => m.to <= match.from) ?? null);
    return true;
  }, [editor, scan, rescan, applyFix, setFocus]);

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

  return { applyOpen, applyRule, step, acceptFocused, acceptAll };
}
