import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorView } from "@tiptap/pm/view";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { WritingRule } from "@/lib/tauri-commands";

export interface RuleMatch {
  from: number;
  to: number;
  ruleId: string;
  ruleText: string;
  severity: string;
  why: string | null;
  suggestion: string | null;
}

interface RuleScanMeta {
  matches?: RuleMatch[];
  /** Mark one match as open — renders data-open on its decoration span. */
  open?: { from: number; to: number } | null;
  /** One match to wash briefly, after "Caught N more" scrolls to it. */
  flash?: { from: number; to: number } | null;
  /** The match whose margin entry the pointer is over. */
  lit?: { from: number; to: number } | null;
  /** The catch the keyboard has stepped to. */
  focus?: { from: number; to: number } | null;
}

type Range = { from: number; to: number };

interface RuleScanState {
  set: DecorationSet;
  matches: RuleMatch[];
  open: Range | null;
  flash: Range | null;
  lit: Range | null;
  focus: Range | null;
}

const ruleScanKey = new PluginKey<RuleScanState>("ruleScan");

const MAX_MATCHES = 200;

interface CompiledMatcher {
  rule: WritingRule;
  regex: RegExp;
}

/**
 * Compile a rule into something that can scan text, mirroring the guard
 * hook's semantics: detection_pattern and ai-slop/heading-patterns
 * example_before are regexes; kill-words rule_text and auto-synthesized
 * example_before are literal substrings.
 */
function compileRule(rule: WritingRule): CompiledMatcher | null {
  const isCandidate = rule.source === "synthesis-candidate" && rule.reviewedAt === null;
  if (isCandidate || rule.writingType !== "general") return null;

  try {
    if (rule.detectionPattern) {
      return userRegex(rule, rule.detectionPattern);
    }
    if (rule.category === "kill-words") {
      return { rule, regex: new RegExp(escapeRegExp(rule.ruleText), "gi") };
    }
    if (rule.exampleBefore) {
      if (rule.category === "auto-synthesized") {
        return { rule, regex: new RegExp(escapeRegExp(rule.exampleBefore), "gi") };
      }
      if (rule.category === "ai-slop" || rule.category === "heading-patterns") {
        return userRegex(rule, rule.exampleBefore);
      }
    }
  } catch {
    return null;
  }
  return null;
}

const MAX_PATTERN_LENGTH = 500;

/**
 * Rule patterns run on the editor thread, where one runaway match freezes the
 * app. Patterns that can backtrack exponentially are skipped: too long, a
 * backreference, or a quantified group that itself holds a quantifier, such as
 * (a+)+ or (?:a*)*. The CLI applies the same check before writing the guard
 * hook (cli/profile/safe_pattern.go).
 */
function userRegex(rule: WritingRule, pattern: string): CompiledMatcher | null {
  if (!isSafePattern(pattern)) return null;
  return { rule, regex: new RegExp(pattern, "gi") };
}

export function isSafePattern(pattern: string): boolean {
  if (pattern.length > MAX_PATTERN_LENGTH) return false;
  if (/\\[1-9]|\\k</.test(pattern)) return false;
  // For each open group: has it seen a quantifier inside?
  const groups: boolean[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") {
      inClass = true;
    } else if (c === "(") {
      groups.push(false);
    } else if (c === ")") {
      const quantifiedInside = groups.pop() ?? false;
      const next = pattern[i + 1];
      const quantifiedGroup = next === "*" || next === "+" || next === "{";
      if (quantifiedInside && quantifiedGroup) return false;
      if (quantifiedInside || quantifiedGroup) markQuantified(groups);
    } else if (c === "*" || c === "+" || c === "{") {
      markQuantified(groups);
    }
  }
  return true;
}

function markQuantified(groups: boolean[]) {
  if (groups.length > 0) groups[groups.length - 1] = true;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Scan the doc for rule violations. Pure + synchronous — regexes run per
 * text node so match positions never cross node boundaries (a deliberate
 * limit; every seeded pattern is single-phrase).
 */
export function scanDocForRules(doc: PMNode, rules: WritingRule[]): RuleMatch[] {
  const matchers = rules.map(compileRule).filter((m): m is CompiledMatcher => m !== null);
  if (matchers.length === 0) return [];

  const matches: RuleMatch[] = [];
  doc.descendants((node, pos) => {
    if (matches.length >= MAX_MATCHES) return false;
    if (node.type.name === "codeBlock") return false;
    if (!node.isText) return true;
    if (node.marks.some((m) => m.type.name === "code")) return true;

    const text = node.text ?? "";
    for (const { rule, regex } of matchers) {
      if (matches.length >= MAX_MATCHES) break;
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        if (m[0].length === 0) break;
        matches.push({
          from: pos + m.index,
          to: pos + m.index + m[0].length,
          ruleId: rule.id,
          ruleText: rule.ruleText,
          severity: rule.severity,
          why: rule.why,
          suggestion: rule.exampleAfter,
        });
        if (matches.length >= MAX_MATCHES) break;
      }
    }
    return true;
  });
  return matches;
}

interface DecoState {
  open: Range | null;
  flash: Range | null;
  lit: Range | null;
  focus: Range | null;
}

function sameRange(m: Range, r: Range | null): boolean {
  return !!r && m.from === r.from && m.to === r.to;
}

function buildDecorations(state: EditorState, matches: RuleMatch[], s: DecoState): DecorationSet {
  const decos = matches
    .filter((m) => m.from < m.to && m.to <= state.doc.content.size)
    .map((m) =>
      Decoration.inline(m.from, m.to, {
        class: `rule-violation rule-violation--${m.severity}`,
        "data-rule-id": m.ruleId,
        ...(sameRange(m, s.open) ? { "data-open": "" } : {}),
        ...(sameRange(m, s.flash) ? { "data-flash": "" } : {}),
        ...(sameRange(m, s.lit) ? { "data-lit": "" } : {}),
        ...(sameRange(m, s.focus) ? { "data-focus": "" } : {}),
      }),
    );
  return DecorationSet.create(state.doc, decos);
}

/**
 * Carry matches across an edit so clicks between scans see where each match
 * now sits. A match whose text the edit touched is dropped until the next
 * scan finds it again.
 */
function mapMatches(matches: RuleMatch[], tr: Transaction): RuleMatch[] {
  const mapped: RuleMatch[] = [];
  for (const m of matches) {
    const from = tr.mapping.mapResult(m.from, 1);
    const to = tr.mapping.mapResult(m.to, -1);
    if (from.deletedAcross || to.deletedAcross || to.pos - from.pos !== m.to - m.from) continue;
    // Retyped text of the same length no longer breaks the rule: drop it until the rescan.
    if (tr.before.textBetween(m.from, m.to) !== tr.doc.textBetween(from.pos, to.pos)) continue;
    mapped.push({ ...m, from: from.pos, to: to.pos });
  }
  return mapped;
}

/**
 * Replace current matches in a single undoable step. Scans the live document
 * rather than trusting ranges captured when a card opened, so an edit in
 * between can't redirect a replacement onto other text. `replacementFor`
 * returns the new text for a match, or null to leave it alone.
 */
export function replaceMatches(
  editor: Editor,
  scan: (doc: PMNode) => RuleMatch[],
  replacementFor: (match: RuleMatch, current: string) => string | null,
): number {
  if (!editor.isEditable) return 0;
  // Overlapping matches can't both apply: the earlier one (the longer, on a tie) wins and the rest wait for review.
  const wanted: { m: RuleMatch; next: string }[] = [];
  let reached = -1;
  for (const m of scan(editor.state.doc).sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (m.from < reached) continue;
    const next = replacementFor(m, editor.state.doc.textBetween(m.from, m.to, "", ""));
    if (next === null) continue;
    wanted.push({ m, next });
    reached = m.to;
  }
  if (wanted.length === 0) return 0;
  // Back to front, so earlier ranges keep their positions.
  // A group of its own, closed on both sides: one Undo gives back the replacements, and neither the typing
  // before them nor the typing after joins that step.
  let tr = closeHistory(editor.state.tr);
  // Each replacement carries the marks of the text it replaces, never the caret's stored marks.
  const doc = editor.state.doc;
  for (const { m, next } of wanted.reverse()) {
    tr = next ? tr.replaceWith(m.from, m.to, doc.type.schema.text(next, doc.nodeAt(m.from)?.marks ?? [])) : tr.delete(m.from, m.to);
  }
  tr.setMeta("addToHistory", true);
  editor.view.dispatch(tr);
  editor.view.dispatch(closeHistory(editor.state.tr));
  return wanted.length;
}

/** Dispatch updated matches into the scan plugin. */
export function setRuleScanMatches(tr: Transaction, matches: RuleMatch[]): Transaction {
  return tr.setMeta(ruleScanKey, { ...(tr.getMeta(ruleScanKey) ?? {}), matches } satisfies RuleScanMeta);
}

/** Wash one match briefly (data-flash); null clears it. */
export function setRuleScanFlash(tr: Transaction, range: Range | null): Transaction {
  return tr.setMeta(ruleScanKey, {
    ...(tr.getMeta(ruleScanKey) ?? {}),
    flash: range ? { from: range.from, to: range.to } : null,
  } satisfies RuleScanMeta);
}

/** Light one match (data-lit) while the pointer is over its margin entry; null clears it. */
export function setRuleScanLit(tr: Transaction, range: Range | null): Transaction {
  return tr.setMeta(ruleScanKey, {
    ...(tr.getMeta(ruleScanKey) ?? {}),
    lit: range ? { from: range.from, to: range.to } : null,
  } satisfies RuleScanMeta);
}

/** Step the keyboard's focus to one catch (data-focus); null clears it. */
export function setRuleScanFocus(tr: Transaction, range: Range | null): Transaction {
  return tr.setMeta(ruleScanKey, {
    ...(tr.getMeta(ruleScanKey) ?? {}),
    focus: range ? { from: range.from, to: range.to } : null,
  } satisfies RuleScanMeta);
}

/** The scan's current matches and the ranges it is marking, for the margin. */
export function getRuleScanState(state: EditorState): Readonly<Omit<RuleScanState, "set">> | undefined {
  return ruleScanKey.getState(state);
}

/** Mark/unmark the match whose card is open — drives the data-open wash. */
export function setRuleScanOpen(
  tr: Transaction,
  open: { from: number; to: number } | null,
): Transaction {
  return tr.setMeta(ruleScanKey, { ...(tr.getMeta(ruleScanKey) ?? {}), open } satisfies RuleScanMeta);
}

/**
 * Open the rule card for a flagged span: marks its match open and tells the
 * app which rule, where, and how many other matches the rule has. Pass the
 * match when the span can't name it (overlapping rules share one span) or
 * there is no span at all.
 */
export function openRuleCard(view: EditorView, el: HTMLElement | null, match?: Range & { ruleId: string }): void {
  // The match payload isn't on the decoration — the listener
  // resolves ruleId → rule from the rules list it already holds.
  const from = match?.from ?? view.posAtDOM(el!, 0);
  const to = match?.to ?? from + (el?.textContent?.length ?? 0);
  const ruleId = match?.ruleId ?? el?.dataset.ruleId ?? "";
  if (from < 0 || to <= from || to > view.state.doc.content.size) return;
  const tr = setRuleScanOpen(view.state.tr, { from, to });
  tr.setMeta("addToHistory", false);
  view.dispatch(tr);
  // All ranges for this rule — lets the card offer "N of M"
  // context and a replace-all without re-scanning.
  const all =
    ruleScanKey
      .getState(view.state)
      ?.matches.filter((m) => m.ruleId === ruleId)
      .map((m) => ({ from: m.from, to: m.to })) ?? [];
  const rect =
    el?.getBoundingClientRect() ??
    (() => {
      try {
        const a = view.coordsAtPos(from, 1);
        const b = view.coordsAtPos(to, -1);
        return new DOMRect(a.left, a.top, Math.max(b.right - a.left, 1), a.bottom - a.top);
      } catch {
        return new DOMRect();
      }
    })();
  window.dispatchEvent(
    new CustomEvent("margin:rule-violation", {
      detail: {
        ruleId,
        rect,
        el,
        from,
        to,
        allRanges: all,
        matched: match || !el ? view.state.doc.textBetween(from, to) : (el.textContent ?? ""),
      },
    }),
  );
}

/**
 * Decorations for text matching active writing rules — corrections
 * resurfacing in the reader. Matches arrive via setRuleScanMatches; the
 * plugin maps them across transactions between scans.
 */
export const RuleScan = Extension.create({
  name: "ruleScan",

  addProseMirrorPlugins() {
    return [
      new Plugin<RuleScanState>({
        key: ruleScanKey,
        state: {
          init: (_config, state) => ({
            set: buildDecorations(state, [], { open: null, flash: null, lit: null, focus: null }),
            matches: [],
            open: null,
            flash: null,
            lit: null,
            focus: null,
          }),
          apply(tr, old, _oldState, newState) {
            const meta = tr.getMeta(ruleScanKey) as RuleScanMeta | undefined;
            if (meta) {
              const next = {
                matches: meta.matches !== undefined ? meta.matches : old.matches,
                open: "open" in meta ? (meta.open ?? null) : old.open,
                flash: "flash" in meta ? (meta.flash ?? null) : old.flash,
                lit: "lit" in meta ? (meta.lit ?? null) : old.lit,
                focus: "focus" in meta ? (meta.focus ?? null) : old.focus,
              };
              // A rescan that drops a catch takes the keyboard's focus and the open card's mark with it.
              const held = (r: Range | null) => (r && next.matches.some((m) => m.from === r.from && m.to === r.to) ? r : null);
              next.focus = held(next.focus);
              if (meta.matches !== undefined) next.open = held(next.open);
              return { ...next, set: buildDecorations(newState, next.matches, next) };
            }
            if (!tr.docChanged) return old;
            const mapRange = (r: Range | null) =>
              r ? { from: tr.mapping.map(r.from), to: tr.mapping.map(r.to) } : null;
            const matches = mapMatches(old.matches, tr);
            // The open card's catch and the keyboard's catch map like a match does, and let go once no live match sits there.
            const mapLive = (r: Range | null): Range | null => {
              if (!r) return null;
              const from = tr.mapping.map(r.from, 1);
              const to = tr.mapping.map(r.to, -1);
              return matches.some((m) => m.from === from && m.to === to) ? { from, to } : null;
            };
            const next = {
              matches,
              open: mapLive(old.open),
              flash: mapRange(old.flash),
              lit: mapRange(old.lit),
              focus: mapLive(old.focus),
            };
            // Underlines follow the validated matches, so a retyped match loses its underline with its entry.
            return { ...next, set: buildDecorations(newState, next.matches, next) };
          },
        },
        props: {
          decorations(state) {
            return ruleScanKey.getState(state)?.set ?? DecorationSet.empty;
          },
          handleClick(view, _pos, event) {
            const el = (event.target as HTMLElement).closest?.(".rule-violation") as HTMLElement | null;
            if (!el) return false;
            // Overlapping rules split a span: open the whole match under the click, not the fragment.
            const start = view.posAtDOM(el, 0);
            const hit = ruleScanKey
              .getState(view.state)
              ?.matches.find((m) => m.ruleId === el.dataset.ruleId && m.from <= start && start < m.to);
            openRuleCard(view, el, hit);
            return false;
          },
        },
      }),
    ];
  },
});
