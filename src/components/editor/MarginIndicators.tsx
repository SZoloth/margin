import { useEffect, useLayoutEffect, useRef, useState, useCallback } from "react";
import type { Highlight, MarginNote } from "@/types/annotations";
import type { Editor } from "@tiptap/core";
import { stackSidenotes } from "@/lib/sidenote-layout";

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
  /** Changes when reader typography changes, so marks are re-measured after reflow. */
  layoutKey?: string;
}

interface IndicatorPosition {
  highlightId: string;
  top: number;
  noteCount: number;
  color: string;
  /** First line of the latest note — fans out beside the dot on hover. */
  preview: string;
  /** Full text of the latest note, shown as a sidenote when the margin is wide. */
  latest: string;
  /** Height of the mark's first line, so the sidenote's hairline meets its middle. */
  lineHeight: number;
}

// Room between stacked sidenotes, and from the text column to a note.
const SIDENOTE_GAP = 12;
const SIDENOTE_INSET = 28;

/** The mark for a highlight: by id, or by text for marks that lost theirs. */
function findMark(editor: Editor, highlightId: string, highlights: Highlight[]): Element | undefined {
  return (
    editor.view.dom.querySelector(`mark[data-highlight-id="${CSS.escape(highlightId)}"]`) ??
    Array.from(editor.view.dom.querySelectorAll("mark[data-color]")).find(
      (m) => m.textContent === highlights.find((h) => h.id === highlightId)?.text_content,
    )
  );
}

export function MarginIndicators({
  editor,
  highlights,
  marginNotes,
  onClickHighlight,
  activeHighlightId,
  layoutKey,
}: MarginIndicatorsProps) {
  const [positions, setPositions] = useState<IndicatorPosition[]>([]);

  const updatePositions = useCallback(() => {
    if (!editor) {
      setPositions([]);
      return;
    }

    // Measure from the grid the margin column sits in, so positions stay
    // right whatever padding the scroll container carries.
    const grid = editor.view.dom.closest(".reader-grid");
    if (!grid) return;
    const gridTop = grid.getBoundingClientRect().top;

    // Pre-build note maps to avoid O(H×N) on every scroll frame
    const noteCountByHighlight = new Map<string, number>();
    const latestNoteByHighlight = new Map<string, MarginNote>();
    for (const n of marginNotes) {
      noteCountByHighlight.set(n.highlight_id, (noteCountByHighlight.get(n.highlight_id) ?? 0) + 1);
      const cur = latestNoteByHighlight.get(n.highlight_id);
      if (!cur || n.updated_at > cur.updated_at) latestNoteByHighlight.set(n.highlight_id, n);
    }

    const highlightsWithNotes = highlights.filter((h) => noteCountByHighlight.has(h.id));

    const newPositions: IndicatorPosition[] = [];

    for (const h of highlightsWithNotes) {
      // Prefer ID-based lookup; fall back to text matching for orphan marks
      const mark =
        editor.view.dom.querySelector(`mark[data-highlight-id="${h.id}"]`) ??
        Array.from(editor.view.dom.querySelectorAll("mark[data-color]")).find(
          (m) => m.textContent === h.text_content,
        );
      if (!mark) continue;

      const markRect = mark.getBoundingClientRect();
      const top = markRect.top - gridTop;
      const latest = latestNoteByHighlight.get(h.id)?.content ?? "";
      newPositions.push({
        highlightId: h.id,
        top,
        noteCount: noteCountByHighlight.get(h.id) ?? 0,
        color: h.color,
        preview: latest.split("\n")[0] ?? "",
        latest,
        lineHeight: mark.getClientRects()[0]?.height ?? markRect.height,
      });
    }

    setPositions(newPositions);
  }, [editor, highlights, marginNotes]);

  useEffect(() => {
    updatePositions();

    // Dots live inside the scroll container and are positioned in document
    // space, so scroll changes nothing — only layout changes (editor updates,
    // window resize) can move a mark's document-space top.
    window.addEventListener("resize", updatePositions);

    if (editor) {
      editor.on("update", updatePositions);
    }

    // Reader settings (font size, spacing, width) and late font loads reflow
    // the text without a window resize or an editor update.
    const reflow = editor && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => updatePositions()) : null;
    if (editor) reflow?.observe(editor.view.dom);
    void document.fonts?.ready.then(() => updatePositions());

    return () => {
      reflow?.disconnect();
      window.removeEventListener("resize", updatePositions);
      if (editor) {
        editor.off("update", updatePositions);
      }
    };
  }, [editor, updatePositions]);

  // Settings write CSS variables in their own effect; measure on the next
  // frame, once the reflow has happened.
  useEffect(() => {
    const id = requestAnimationFrame(() => updatePositions());
    return () => cancelAnimationFrame(id);
  }, [layoutKey, updatePositions]);

  // Wide margins show each highlight's latest note. Notes keep document order and push
  // down past the one above, so they never overlap; a hairline runs from the
  // column edge at the mark's line to wherever its note landed.
  const sidenoteRefs = useRef(new Map<string, HTMLButtonElement>());
  const linkRefs = useRef(new Map<string, SVGPathElement>());
  useLayoutEffect(() => {
    const shown = positions.filter((pos) => {
      const note = sidenoteRefs.current.get(pos.highlightId);
      return note !== undefined && note.offsetParent !== null;
    });
    const tops = stackSidenotes(
      shown.map((pos) => ({ top: pos.top, height: sidenoteRefs.current.get(pos.highlightId)!.offsetHeight })),
      SIDENOTE_GAP,
    );
    shown.forEach((pos, i) => {
      const top = tops[i]!;
      sidenoteRefs.current.get(pos.highlightId)!.style.top = `${top}px`;
      const link = linkRefs.current.get(pos.highlightId);
      if (!link) return;
      const y1 = pos.top + pos.lineHeight / 2;
      const y2 = top + 10;
      // The link layer starts 16px inside the text column's padding.
      const x2 = SIDENOTE_INSET + 16 - 6;
      link.setAttribute("d", `M0 ${y1} C${x2 / 2} ${y1} ${x2 / 2} ${y2} ${x2} ${y2}`);
    });
  }, [positions]);

  if (positions.length === 0) return null;

  return (
    <>
      <svg className="sidenote-links" aria-hidden="true">
        {positions.map((pos) => (
          <path
            key={pos.highlightId}
            ref={(el) => {
              if (el) linkRefs.current.set(pos.highlightId, el);
              else linkRefs.current.delete(pos.highlightId);
            }}
            style={{ opacity: pos.highlightId === activeHighlightId ? 0 : undefined }}
          />
        ))}
      </svg>
      {positions.map((pos) => (
        <button
          key={`note-${pos.highlightId}`}
          type="button"
          className="sidenote"
          ref={(el) => {
            if (el) sidenoteRefs.current.set(pos.highlightId, el);
            else sidenoteRefs.current.delete(pos.highlightId);
          }}
          style={{
            top: pos.top,
            opacity: pos.highlightId === activeHighlightId ? 0 : undefined,
            visibility: pos.highlightId === activeHighlightId ? "hidden" : undefined,
          }}
          onClick={() => {
            if (!editor) return;
            const mark = findMark(editor, pos.highlightId, highlights);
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
              const current = findMark(editor, pos.highlightId, highlights);
              if (current?.isConnected) onClickHighlight(pos.highlightId, current.getBoundingClientRect());
            });
          }}
        >
          <span className="sidenote-text">{pos.latest}</span>
          {pos.noteCount > 1 && <span className="sidenote-count">{pos.noteCount} notes</span>}
        </button>
      ))}
      {positions.map((pos) => (
        <div
          key={pos.highlightId}
          className="margin-indicator"
          style={{
            top: pos.top,
            // The open thread is the indicator — hide the duplicate dot.
            opacity: pos.highlightId === activeHighlightId ? 0 : 1,
            visibility: pos.highlightId === activeHighlightId ? "hidden" : "visible",
            transition: "opacity 140ms ease",
          }}
        >
          {pos.preview && (
            <div className="margin-note-peek" aria-hidden="true">
              {pos.preview}
            </div>
          )}
          <button
            type="button"
            className="margin-indicator-dot"
            onClick={() => {
              if (!editor) return;
              // Prefer ID-based lookup; fall back to text matching for orphan marks
              const mark =
                editor.view.dom.querySelector(`mark[data-highlight-id="${pos.highlightId}"]`) ??
                Array.from(editor.view.dom.querySelectorAll("mark[data-color]")).find(
                  (m) => m.textContent === highlights.find((h) => h.id === pos.highlightId)?.text_content,
                );
              if (mark) {
                onClickHighlight(pos.highlightId, mark.getBoundingClientRect());
              }
            }}
            aria-label={`${pos.noteCount} note${pos.noteCount !== 1 ? "s" : ""}`}
            title={`${pos.noteCount} note${pos.noteCount !== 1 ? "s" : ""}`}
          >
            <span
              style={{
                display: "block",
                width: 10,
                height: 10,
                borderRadius: "50%",
                backgroundColor: DOT_COLORS[pos.color] ?? `var(--color-highlight-${pos.color})`,
              }}
            />
          </button>
        </div>
      ))}
    </>
  );
}
