import { Fragment, useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from "react";
import type { Highlight, MarginNote } from "@/types/annotations";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import {
  placeMargin,
  type MarginEntry,
  type MarginEntryKind,
  type MarginLayout,
  type Room,
} from "@/lib/sidenote-layout";
import { cn } from "@/lib/cn";
import type { MarginMode } from "@/lib/margin-mode";
import {
  getRuleScanState,
  openRuleCard,
  setRuleScanLit,
  type RuleMatch,
} from "./extensions/rule-scan";

const DOT_COLORS: Record<string, string> = {
  yellow: "#c9b463",
  blue: "#8da8c4",
  green: "#8bb07a",
  pink: "#c48da8",
  orange: "#c4a07a",
};

interface MarginIndicatorsProps {
  editor: Editor | null;
  highlights: Highlight[];
  marginNotes: MarginNote[];
  onClickHighlight: (highlightId: string, rect: DOMRect) => void;
  /** Highlight whose thread is open — its dot dims so the card is the indicator. */
  activeHighlightId?: string | null;
  /** All: notes and catches. Notes: only highlights with notes. Off: nothing in the margin. */
  mode: MarginMode;
  /** Changes when reader typography changes, so marks are re-measured after reflow. */
  layoutKey?: string;
}

interface AnchorBase {
  id: string;
  kind: MarginEntryKind;
  /** Top of the passage's first line, in the reader grid's coordinates. */
  top: number;
  lineHeight: number;
  roomKey: string;
  /** Document position of the passage's start, to order entries on one line. */
  pos: number;
  /** Bottom of the top-level block the passage sits in. */
  blockBottom: number;
}

interface NoteAnchor extends AnchorBase {
  type: "note";
  highlightId: string;
  noteCount: number;
  color: string;
  /** First line of the latest note — fans out beside the dot on hover. */
  preview: string;
  /** Full text of the latest note. */
  latest: string;
}

interface CatchAnchor extends AnchorBase {
  type: "catch";
  ruleId: string;
  from: number;
  to: number;
  label: string;
  /** The suggested replacement, or null when the fix is to cut. */
  fix: string | null;
}

type Anchor = NoteAnchor | CatchAnchor;

// Room between stacked entries, and from the text column to an entry.
const MARGIN_GAP = 6;
const SIDENOTE_INSET = 28;
// A room reaches this far below its own block when the next marked passage is further off.
const ROOM_REACH = 72;
const NEXT_PASSAGE_CLEARANCE = 4;

const EMPTY_LAYOUT: MarginLayout = { placed: [], folds: [] };

const catchId = (m: { ruleId: string; from: number; to: number }) => `catch:${m.ruleId}:${m.from}:${m.to}`;

function asKind(severity: string): MarginEntryKind {
  return severity === "must-fix" || severity === "nice-to-fix" ? severity : "should-fix";
}

function sameLayout(a: MarginLayout, b: MarginLayout): boolean {
  return (
    a.placed.length === b.placed.length &&
    a.folds.length === b.folds.length &&
    a.placed.every((p, i) => p.id === b.placed[i]!.id && p.top === b.placed[i]!.top) &&
    a.folds.every((f, i) => {
      const g = b.folds[i]!;
      return f.roomKey === g.roomKey && f.top === g.top && f.hidden === g.hidden && f.open === g.open;
    })
  );
}

/** The mark for a highlight: by id, or by text for marks that lost theirs. */
function findMark(editor: Editor, highlightId: string, highlights: Highlight[]): Element | undefined {
  return (
    editor.view.dom.querySelector(`mark[data-highlight-id="${CSS.escape(highlightId)}"]`) ??
    Array.from(editor.view.dom.querySelectorAll("mark[data-color]")).find(
      (m) => m.textContent === highlights.find((h) => h.id === highlightId)?.text_content,
    )
  );
}

function catchLabel(m: RuleMatch): string {
  return m.ruleText.replace(/\s+/g, " ").trim();
}

export function MarginIndicators({
  editor,
  highlights,
  marginNotes,
  onClickHighlight,
  activeHighlightId,
  mode,
  layoutKey,
}: MarginIndicatorsProps) {
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [layout, setLayout] = useState<MarginLayout>(EMPTY_LAYOUT);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [litId, setLitId] = useState<string | null>(null);
  const [focusRange, setFocusRange] = useState<{ from: number; to: number } | null>(null);

  const updatePositions = useCallback(() => {
    if (!editor || editor.isDestroyed || mode === "off") {
      setAnchors((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const view = editor.view;
    const dom = view.dom;

    // Measure from the grid the margin column sits in, so positions stay
    // right whatever padding the scroll container carries.
    const grid = dom.closest(".reader-grid");
    if (!grid) return;
    const gridTop = grid.getBoundingClientRect().top;

    // A passage's room is the top-level block it sits in.
    const rooms = new Map<Element, { key: string; bottom: number }>();
    const roomOf = (node: Node | null, offset = 0): { key: string; bottom: number } | null => {
      let el: Element | null | undefined = node === dom ? dom.children[Math.min(offset, dom.children.length - 1)] : node instanceof Element ? node : node?.parentElement;
      while (el && el.parentElement !== dom) el = el.parentElement;
      if (!el) return null;
      let room = rooms.get(el);
      if (!room) {
        room = {
          key: String(view.posAtDOM(el, 0)),
          bottom: el.getBoundingClientRect().bottom - gridTop,
        };
        rooms.set(el, room);
      }
      return room;
    };

    // Pre-build note maps to avoid O(H×N) on every scroll frame
    const noteCountByHighlight = new Map<string, number>();
    const latestNoteByHighlight = new Map<string, MarginNote>();
    for (const n of marginNotes) {
      noteCountByHighlight.set(n.highlight_id, (noteCountByHighlight.get(n.highlight_id) ?? 0) + 1);
      const cur = latestNoteByHighlight.get(n.highlight_id);
      if (!cur || n.updated_at > cur.updated_at) latestNoteByHighlight.set(n.highlight_id, n);
    }

    const next: Anchor[] = [];

    // A highlight gets a margin entry only when it carries a note.
    for (const h of highlights) {
      if (!noteCountByHighlight.has(h.id)) continue;
      const mark = findMark(editor, h.id, highlights);
      if (!mark) continue;
      const room = roomOf(mark);
      if (!room) continue;
      const markRect = mark.getBoundingClientRect();
      const latest = latestNoteByHighlight.get(h.id)?.content ?? "";
      next.push({
        type: "note",
        id: `note:${h.id}`,
        kind: "note",
        highlightId: h.id,
        top: markRect.top - gridTop,
        lineHeight: mark.getClientRects()[0]?.height ?? markRect.height,
        roomKey: room.key,
        pos: view.posAtDOM(mark, 0),
        blockBottom: room.bottom,
        noteCount: noteCountByHighlight.get(h.id) ?? 0,
        color: h.color,
        preview: latest.split("\n")[0] ?? "",
        latest,
      });
    }

    for (const m of mode === "all" ? (getRuleScanState(editor.state)?.matches ?? []) : []) {
      try {
        const coords = view.coordsAtPos(m.from, 1);
        const at = view.domAtPos(m.from, 1);
        const room = roomOf(at.node, at.offset);
        if (!room) continue;
        next.push({
          type: "catch",
          id: catchId(m),
          kind: asKind(m.severity),
          ruleId: m.ruleId,
          from: m.from,
          to: m.to,
          top: coords.top - gridTop,
          lineHeight: coords.bottom - coords.top,
          roomKey: room.key,
          pos: m.from,
          blockBottom: room.bottom,
          label: catchLabel(m),
          // A suggestion that is only whitespace still replaces the match; say so instead of showing "cut".
          fix: m.suggestion ? m.suggestion.trim() || "a space" : null,
        });
      } catch {
        // A match the view can't place right now (mid-edit): the next scan finds it.
      }
    }

    // Entries a few pixels apart share a line: the earlier passage goes first.
    next.sort((a, b) => (Math.abs(a.top - b.top) < 4 ? a.pos - b.pos : a.top - b.top));
    setAnchors(next);
  }, [editor, highlights, marginNotes, mode]);

  const scheduled = useRef(0);
  const scheduleUpdate = useCallback(() => {
    if (scheduled.current) return;
    scheduled.current = requestAnimationFrame(() => {
      scheduled.current = 0;
      updatePositions();
    });
  }, [updatePositions]);

  useEffect(() => {
    updatePositions();

    // Entries live inside the scroll container and are positioned in document
    // space, so scroll changes nothing — only layout changes (editor updates,
    // window resize) can move a mark's document-space top.
    window.addEventListener("resize", scheduleUpdate);

    // Rescans change the catches without changing the document.
    let last = editor ? getRuleScanState(editor.state) : undefined;
    const onTransaction = () => {
      if (!editor || editor.isDestroyed) return;
      const cur = getRuleScanState(editor.state);
      if (!cur || cur === last) return;
      if (cur.matches !== last?.matches) scheduleUpdate();
      const f = cur.focus;
      setFocusRange((prev) => (prev?.from === f?.from && prev?.to === f?.to ? prev : f));
      last = cur;
    };
    if (editor) {
      editor.on("update", scheduleUpdate);
      editor.on("transaction", onTransaction);
    }

    // Reader settings (font size, spacing, width) and late font loads reflow
    // the text without a window resize or an editor update.
    const reflow = editor && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => scheduleUpdate()) : null;
    if (editor) reflow?.observe(editor.view.dom);
    void document.fonts?.ready.then(() => scheduleUpdate());

    return () => {
      reflow?.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
      if (scheduled.current) cancelAnimationFrame(scheduled.current);
      scheduled.current = 0;
      if (editor) {
        editor.off("update", scheduleUpdate);
        editor.off("transaction", onTransaction);
      }
    };
  }, [editor, updatePositions, scheduleUpdate]);

  // Settings write CSS variables in their own effect; measure on the next
  // frame, once the reflow has happened.
  useEffect(() => {
    const id = requestAnimationFrame(() => updatePositions());
    return () => cancelAnimationFrame(id);
  }, [layoutKey, updatePositions]);

  // A different document starts with every room folded. A room is named by
  // where its block starts, so an edit above it carries the key along.
  useEffect(() => setExpanded(new Set()), [editor]);
  useEffect(() => {
    if (!editor) return;
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      setExpanded((prev) =>
        prev.size === 0 ? prev : new Set([...prev].map((key) => String(transaction.mapping.map(Number(key), -1)))),
      );
    };
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
    };
  }, [editor]);

  const entryRefs = useRef(new Map<string, HTMLButtonElement>());
  // Hover and keyboard focus unclamp a long note; placement keeps the height it rests at.
  const restHeights = useRef(new Map<string, { fits: string; height: number }>());

  // Entries are measured where they rest, then placed: priority decides what a
  // paragraph's room can hold and the rest folds into "+N more". Narrow
  // margins hide the entries (display: none), and keep the dots.
  useLayoutEffect(() => {
    const measured = anchors.filter((a) => {
      const el = entryRefs.current.get(a.id);
      return el !== undefined && el.offsetParent !== null;
    });
    if (measured.length === 0) {
      setLayout((prev) => (prev === EMPTY_LAYOUT ? prev : EMPTY_LAYOUT));
      return;
    }
    const live = new Set(anchors.map((a) => a.id));
    for (const id of restHeights.current.keys()) if (!live.has(id)) restHeights.current.delete(id);
    const restHeight = (id: string) => {
      const el = entryRefs.current.get(id)!;
      // The cached height holds while the same text sits in a column of the same width.
      const fits = `${el.clientWidth}:${el.textContent}`;
      const cached = restHeights.current.get(id);
      if (cached?.fits === fits && el.matches(":hover, :focus-visible")) return cached.height;
      restHeights.current.set(id, { fits, height: el.offsetHeight });
      return el.offsetHeight;
    };
    const entries: MarginEntry[] = measured.map((a) => ({
      id: a.id,
      kind: a.kind,
      anchorTop: a.top,
      height: restHeight(a.id),
      roomKey: a.roomKey,
    }));

    // A room reaches down to the next marked passage, but never far past its own block.
    const firstTop = new Map<string, number>();
    const blockBottom = new Map<string, number>();
    for (const a of measured) {
      if (!firstTop.has(a.roomKey)) firstTop.set(a.roomKey, a.top);
      blockBottom.set(a.roomKey, a.blockBottom);
    }
    const order = [...firstTop.entries()].sort((a, b) => a[1] - b[1]).map(([key]) => key);
    const rooms: Room[] = order.map((key, i) => {
      const nextKey = order[i + 1];
      const reach = blockBottom.get(key)! + ROOM_REACH;
      return {
        key,
        bottom: nextKey === undefined ? reach : Math.min(firstTop.get(nextKey)! - NEXT_PASSAGE_CLEARANCE, reach),
      };
    });

    const next = placeMargin(entries, rooms, expanded, MARGIN_GAP);
    setLayout((prev) => (sameLayout(prev, next) ? prev : next));
  }, [anchors, expanded]);

  const tops = useMemo(() => new Map(layout.placed.map((p) => [p.id, p.top])), [layout]);

  // The keyboard stepped to a catch: open its room if it is folded, then bring its entry into view.
  const focusedId = useMemo(
    () =>
      focusRange
        ? (anchors.find((a) => a.type === "catch" && a.from === focusRange.from && a.to === focusRange.to)?.id ?? null)
        : null,
    [anchors, focusRange],
  );
  const scrolledTo = useRef<string | null>(null);
  const unfoldedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!focusedId) {
      scrolledTo.current = null;
      unfoldedFor.current = null;
      return;
    }
    if (layout.placed.length === 0) return;
    if (!tops.has(focusedId)) {
      // Once per stop, so "Show less" afterwards is the reader's call.
      if (unfoldedFor.current === focusedId) return;
      unfoldedFor.current = focusedId;
      const room = anchors.find((a) => a.id === focusedId)?.roomKey;
      if (room !== undefined) setExpanded((prev) => (prev.has(room) ? prev : new Set(prev).add(room)));
      return;
    }
    if (scrolledTo.current === focusedId) return;
    scrolledTo.current = focusedId;
    entryRefs.current.get(focusedId)?.scrollIntoView?.({ block: "nearest" });
  }, [focusedId, anchors, layout, tops]);

  const toggleRoom = (roomKey: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(roomKey)) next.delete(roomKey);
      else next.add(roomKey);
      return next;
    });

  // Hovering a passage lights its entry, and hovering an entry lights its passage.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const over = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const mark = target?.closest<HTMLElement>("mark[data-highlight-id]");
      // A highlight without a note has no entry to light: fall through to any catch inside it.
      if (mark?.dataset.highlightId && entryRefs.current.has(`note:${mark.dataset.highlightId}`)) {
        return setLitId(`note:${mark.dataset.highlightId}`);
      }
      const span = target?.closest<HTMLElement>(".rule-violation");
      if (span) {
        const pos = editor.view.posAtDOM(span, 0);
        const match = getRuleScanState(editor.state)?.matches.find(
          (m) => m.ruleId === span.dataset.ruleId && m.from <= pos && pos < m.to,
        );
        if (match) return setLitId(catchId(match));
      }
      setLitId(null);
    };
    const out = () => setLitId(null);
    dom.addEventListener("mouseover", over);
    dom.addEventListener("mouseleave", out);
    return () => {
      dom.removeEventListener("mouseover", over);
      dom.removeEventListener("mouseleave", out);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    dom.querySelectorAll("mark[data-lit]").forEach((m) => m.removeAttribute("data-lit"));
    if (litId?.startsWith("note:")) {
      const id = litId.slice("note:".length);
      dom.querySelectorAll(`mark[data-highlight-id="${CSS.escape(id)}"]`).forEach((m) => m.setAttribute("data-lit", ""));
    }
    const lit = anchors.find((a): a is CatchAnchor => a.type === "catch" && a.id === litId);
    const range = lit ? { from: lit.from, to: lit.to } : null;
    const current = getRuleScanState(editor.state)?.lit ?? null;
    if (current?.from !== range?.from || current?.to !== range?.to) {
      const tr = setRuleScanLit(editor.state.tr, range);
      tr.setMeta("addToHistory", false);
      editor.view.dispatch(tr);
    }
  }, [editor, litId, anchors]);

  const openNote = (a: NoteAnchor) => {
    if (!editor) return;
    const mark = findMark(editor, a.highlightId, highlights);
    if (!mark) return;
    // A stacked note can sit well below its passage: bring the
    // passage into view so the thread anchors to visible text.
    const r = mark.getBoundingClientRect();
    if (r.top < 72 || r.bottom > window.innerHeight) {
      mark.scrollIntoView({ block: "center", behavior: "instant" });
    }
    requestAnimationFrame(() => {
      // The document may have changed in between: re-resolve the mark.
      if (editor.isDestroyed) return;
      const current = findMark(editor, a.highlightId, highlights);
      if (current?.isConnected) onClickHighlight(a.highlightId, current.getBoundingClientRect());
    });
  };

  const openCatch = (a: CatchAnchor) => {
    if (!editor || editor.isDestroyed) return;
    // Entries refresh a frame after an edit: act only on a match the scan still holds.
    const live = getRuleScanState(editor.state)?.matches.find(
      (m) => m.ruleId === a.ruleId && m.from === a.from && m.to === a.to,
    );
    if (!live) return;
    const spans = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(".rule-violation"));
    // Overlapping rules share a span; it still anchors the card where the passage sits.
    const span =
      spans.find((el) => el.dataset.ruleId === a.ruleId && editor.view.posAtDOM(el, 0) === a.from) ??
      spans.find((el) => editor.view.posAtDOM(el, 0) === a.from) ??
      null;
    const r = span?.getBoundingClientRect();
    if (span && r && (r.top < 72 || r.bottom > window.innerHeight)) span.scrollIntoView({ block: "center", behavior: "instant" });
    openRuleCard(editor.view, span, live);
  };

  if (anchors.length === 0) return null;

  // A note is tied to its passage by a hairline; a catch only while lit.
  const links = anchors.filter((a) => {
    const top = tops.get(a.id);
    if (top === undefined) return false;
    return a.type === "note" || a.id === litId;
  });
  const notes = anchors.filter((a): a is NoteAnchor => a.type === "note");
  const foldByRoom = new Map(layout.folds.map((f) => [f.roomKey, f]));

  return (
    <>
      <svg className="sidenote-links" aria-hidden="true">
        {links.map((a) => {
          const top = tops.get(a.id)!;
          const y1 = a.top + a.lineHeight / 2;
          const y2 = top + 10;
          // The link layer starts 16px inside the text column's padding.
          const x2 = SIDENOTE_INSET + 16 - 6;
          return (
            <path
              key={a.id}
              d={`M0 ${y1} C${x2 / 2} ${y1} ${x2 / 2} ${y2} ${x2} ${y2}`}
              data-kind={a.kind}
              style={{ opacity: a.type === "note" && a.highlightId === activeHighlightId ? 0 : undefined }}
            />
          );
        })}
      </svg>
      {anchors.map((a) => {
        // A room's chip comes first in tab order, so entries it reveals follow it.
        const fold = foldByRoom.get(a.roomKey);
        if (fold) foldByRoom.delete(a.roomKey);
        const top = tops.get(a.id);
        const hiddenByCard = a.type === "note" && a.highlightId === activeHighlightId;
        const folded = top === undefined;
        return (
          <Fragment key={a.id}>
            {fold && (
              <button
                type="button"
                className="margin-fold"
                style={{ top: fold.top }}
                aria-expanded={fold.open}
                onClick={() => toggleRoom(fold.roomKey)}
              >
                {fold.open ? "Show less" : `+${fold.hidden} more`}
              </button>
            )}
            <button
              type="button"
              className={cn("sidenote", a.type === "catch" && "sidenote--catch")}
              data-kind={a.kind}
              data-lit={a.id === litId ? "" : undefined}
            data-focused={a.id === focusedId ? "" : undefined}
              ref={(el) => {
                if (el) entryRefs.current.set(a.id, el);
                else entryRefs.current.delete(a.id);
              }}
              style={{
                top: top ?? a.top,
                opacity: hiddenByCard ? 0 : undefined,
                visibility: hiddenByCard || folded ? "hidden" : undefined,
                pointerEvents: folded ? "none" : undefined,
              }}
              tabIndex={folded ? -1 : undefined}
              aria-hidden={folded || undefined}
              onMouseEnter={() => setLitId(a.id)}
              onMouseLeave={() => setLitId((cur) => (cur === a.id ? null : cur))}
              onFocus={() => setLitId(a.id)}
              onBlur={() => setLitId((cur) => (cur === a.id ? null : cur))}
              onClick={() => (a.type === "note" ? openNote(a) : openCatch(a))}
            >
              {a.type === "note" ? (
                <>
                  <span className="sidenote-text">{a.latest}</span>
                  {a.noteCount > 1 && <span className="sidenote-count">{a.noteCount} notes</span>}
                </>
              ) : (
                <span className="sidenote-text">
                  <span className="sidenote-rule">{a.label}</span>{" "}
                  <span className="sidenote-fix">→ {a.fix ?? "cut"}</span>
                </span>
              )}
            </button>
          </Fragment>
        );
      })}
      {notes.map((a) => (
        <div
          key={`dot-${a.highlightId}`}
          className="margin-indicator"
          style={{
            top: a.top,
            // The open thread is the indicator — hide the duplicate dot.
            opacity: a.highlightId === activeHighlightId ? 0 : 1,
            visibility: a.highlightId === activeHighlightId ? "hidden" : "visible",
            transition: "opacity 140ms ease",
          }}
        >
          {a.preview && (
            <div className="margin-note-peek" aria-hidden="true">
              {a.preview}
            </div>
          )}
          <button
            type="button"
            className="margin-indicator-dot"
            onClick={() => openNote(a)}
            aria-label={`${a.noteCount} note${a.noteCount !== 1 ? "s" : ""}`}
            title={`${a.noteCount} note${a.noteCount !== 1 ? "s" : ""}`}
          >
            <span
              style={{
                display: "block",
                width: 10,
                height: 10,
                borderRadius: "50%",
                backgroundColor: DOT_COLORS[a.color] ?? `var(--color-highlight-${a.color})`,
              }}
            />
          </button>
        </div>
      ))}
    </>
  );
}
