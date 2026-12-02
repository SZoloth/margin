import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Settings } from "@/hooks/useSettings";
import { useAnimatedPresence } from "@/hooks/useAnimatedPresence";
import { SegmentedControl } from "@/components/settings/SegmentedControl";
import { ToggleSwitch } from "@/components/settings/ToggleSwitch";
import {
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_OPTIONS,
  LINE_SPACING_OPTIONS,
  READER_WIDTH_OPTIONS,
} from "@/components/settings/ReadingSection";

interface ReaderSettingsProps {
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  isOpen: boolean;
  onClose: () => void;
  /** The control the popover hangs from; clicking it is not an outside click. */
  anchorRef: React.RefObject<HTMLElement | null>;
}

// Same as the palette's and Settings' section labels: 12px, sentence case.
const rowLabel: React.CSSProperties = {
  fontSize: "var(--text-sm)",
  fontWeight: 600,
  color: "var(--color-text-secondary)",
  fontFamily: "var(--font-sans)",
};

// Practical Typography–faithful combo: serif, ~18px, tighter leading
// (1.5 ≈ Butterick's 120–145% ceiling for comfortable reading), ~66ch.
const RECOMMENDED: Pick<
  Settings,
  "fontFamily" | "fontSize" | "lineSpacing" | "readerWidth"
> = {
  fontFamily: "serif",
  fontSize: "default",
  lineSpacing: "compact",
  readerWidth: "default",
};

/**
 * In-reader typography controls (the View menu's "Text size and font…").
 * Mirrors the Reading settings section through the same persisted settings
 * keys: one source of truth, two surfaces.
 */
export function ReaderSettings({ settings, setSetting, isOpen, onClose, anchorRef }: ReaderSettingsProps) {
  const { isMounted, isVisible } = useAnimatedPresence(isOpen, 150);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  const isRecommended =
    settings.fontFamily === RECOMMENDED.fontFamily &&
    settings.fontSize === RECOMMENDED.fontSize &&
    settings.lineSpacing === RECOMMENDED.lineSpacing &&
    settings.readerWidth === RECOMMENDED.readerWidth;

  useLayoutEffect(() => {
    if (!isOpen) return;
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setAnchor({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
  }, [isOpen, anchorRef]);

  useEffect(() => {
    if (isOpen && isMounted && anchor) {
      popoverRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
    }
  }, [isOpen, isMounted, anchor]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        anchorRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, anchorRef]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current && !popoverRef.current.contains(target) && !anchorRef.current?.contains(target)) {
        onClose();
      }
    };
    // Capture: Tauri stops a press on a titlebar drag region before it bubbles, and that press must still close the popover.
    const timer = setTimeout(() => {
      window.addEventListener("mousedown", handleClick, true);
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("mousedown", handleClick, true);
    };
  }, [isOpen, onClose, anchorRef]);

  return (
    <>
      {isMounted && anchor &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Reading settings"
            inert={!isOpen}
            style={{
              position: "fixed",
              top: anchor.top,
              right: anchor.right,
              zIndex: 600,
              backgroundColor: "var(--color-page)",
              border: "1px solid var(--color-border)",
              borderRadius: "var(--radius-lg)",
              padding: "14px 16px",
              boxShadow: "var(--shadow-lg)",
              display: "flex",
              flexDirection: "column",
              gap: 12,
              opacity: isVisible ? 1 : 0,
              transform: isVisible ? "scale(1) translateY(0)" : "scale(0.97) translateY(-4px)",
              transformOrigin: "top right",
              transition: isVisible
                ? "opacity 150ms var(--ease-entrance), transform 150ms var(--ease-entrance)"
                : "opacity 120ms var(--ease-exit), transform 120ms var(--ease-exit)",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={rowLabel}>Typeface</span>
              <SegmentedControl
                options={FONT_FAMILY_OPTIONS}
                value={settings.fontFamily}
                onChange={(v) => setSetting("fontFamily", v)}
                ariaLabel="Typeface"
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={rowLabel}>Size</span>
              <SegmentedControl
                options={FONT_SIZE_OPTIONS}
                value={settings.fontSize}
                onChange={(v) => setSetting("fontSize", v)}
                ariaLabel="Font size"
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={rowLabel}>Spacing</span>
              <SegmentedControl
                options={LINE_SPACING_OPTIONS}
                value={settings.lineSpacing}
                onChange={(v) => setSetting("lineSpacing", v)}
                ariaLabel="Line spacing"
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={rowLabel}>Width</span>
              <SegmentedControl
                options={READER_WIDTH_OPTIONS}
                value={settings.readerWidth}
                onChange={(v) => setSetting("readerWidth", v)}
                ariaLabel="Reader width"
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span id="reader-controls-ai-tells" style={rowLabel}>AI tells</span>
              <ToggleSwitch
                checked={settings.aiTells}
                onChange={(v) => setSetting("aiTells", v)}
                ariaLabelledBy="reader-controls-ai-tells"
              />
            </div>
            <div
              style={{
                borderTop: "1px solid var(--color-border)",
                paddingTop: 10,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setSetting("fontFamily", RECOMMENDED.fontFamily);
                  setSetting("fontSize", RECOMMENDED.fontSize);
                  setSetting("lineSpacing", RECOMMENDED.lineSpacing);
                  setSetting("readerWidth", RECOMMENDED.readerWidth);
                }}
                disabled={isRecommended}
                style={{
                  fontSize: "var(--text-sm)",
                  fontWeight: 500,
                  color: isRecommended
                    ? "var(--color-text-tertiary)"
                    : "var(--color-text-primary)",
                  background: "none",
                  border: "none",
                  padding: 0,
                  cursor: isRecommended ? "default" : "pointer",
                }}
              >
                {isRecommended ? "Recommended settings applied" : "Reset to recommended"}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
