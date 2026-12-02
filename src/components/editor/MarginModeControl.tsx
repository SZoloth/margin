import { MARGIN_MODES, type MarginMode } from "@/lib/margin-mode";
import { tooltip } from "@/lib/commands";

const LABELS: Record<MarginMode, string> = { all: "All", notes: "Notes", off: "Off" };

interface MarginModeControlProps {
  mode: MarginMode;
  onChange: (mode: MarginMode) => void;
}

/** Three segments for what the right margin shows. ⌃⌘M cycles them. */
export function MarginModeControl({ mode, onChange }: MarginModeControlProps) {
  return (
    <div className="margin-mode" role="radiogroup" aria-label="Margin" title={tooltip("cycle-margin", "Margin: All, Notes, Off")}>
      {MARGIN_MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={m === mode}
          className="margin-mode-option"
          onClick={() => onChange(m)}
        >
          {LABELS[m]}
        </button>
      ))}
    </div>
  );
}
