interface SettingRowProps {
  label: string;
  /** Id for the label, so a control can point at it with aria-labelledby. */
  labelId?: string;
  description?: string;
  children: React.ReactNode;
}

export function SettingRow({ label, labelId, description, children }: SettingRowProps) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-2.5">
      <div className="flex flex-col">
        <span id={labelId} className="text-[length:var(--text-ui)] font-medium text-[var(--color-text-primary)]">
          {label}
        </span>
        {description && (
          <span className="mt-0.5 text-[length:var(--text-sm)] text-[var(--color-text-secondary)]">
            {description}
          </span>
        )}
      </div>
      <div>{children}</div>
    </div>
  );
}
