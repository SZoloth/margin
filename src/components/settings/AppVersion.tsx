import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import type { useUpdater } from "@/hooks/useUpdater";

interface AppVersionProps {
  updater: ReturnType<typeof useUpdater>;
}

/** The version and the update check, quiet at the foot of the Settings sidebar. */
export function AppVersion({ updater }: AppVersionProps) {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    // Without a version (no app shell to ask), the line reads plain "Margin".
    getVersion().then(setVersion).catch(() => setVersion(""));
  }, []);

  const label = updater.installing
    ? "Installing…"
    : updater.checking
      ? "Checking…"
      : updater.available
        ? `Update to ${updater.version}`
        : "Check for updates";

  return (
    <div className="flex flex-col items-start gap-1 px-5 pb-5 text-[length:var(--text-sm)]">
      <p className="tabular-nums text-[var(--color-text-tertiary)]">{version === null ? "Margin …" : `Margin ${version}`.trim()}</p>
      <button
        type="button"
        onClick={updater.available ? updater.install : updater.recheck}
        disabled={updater.checking || updater.installing}
        className={
          updater.available
            ? "font-semibold text-[var(--color-text-primary)] hover:underline disabled:opacity-60"
            : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-60 transition-colors duration-150"
        }
      >
        {label}
      </button>
      {updater.error && <p role="status" className="text-[var(--color-text-secondary)]">{updater.error}</p>}
    </div>
  );
}
