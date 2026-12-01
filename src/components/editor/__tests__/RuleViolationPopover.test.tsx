import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { RuleViolationPopover } from "../RuleViolationPopover";
import type { WritingRule } from "@/lib/tauri-commands";

const rule: WritingRule = {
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
  detectionPattern: null,
  createdAt: 1,
  updatedAt: 1,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RuleViolationPopover", () => {
  it("a second dismiss before the first lands does not close the next card", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const props = { rule, rect: new DOMRect(0, 0, 10, 10), anchorEl: null, allRanges: [], matched: "leverage", onClose };
    const { rerender } = render(<RuleViolationPopover {...props} from={1} to={9} />);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Escape" });
    // Another catch opens while the first card is still animating out.
    rerender(<RuleViolationPopover {...props} from={20} to={28} />);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("stops taking Replace the moment it starts closing", () => {
    vi.useFakeTimers();
    const props = { rule, rect: new DOMRect(0, 0, 10, 10), anchorEl: null, allRanges: [], matched: "leverage", onClose: vi.fn() };
    const { container } = render(<RuleViolationPopover {...props} from={1} to={9} onApply={vi.fn()} />);
    const card = container.ownerDocument.querySelector(".rule-violation-popover")!;
    expect(card.hasAttribute("inert")).toBe(false);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(card.hasAttribute("inert")).toBe(true);
  });
});
