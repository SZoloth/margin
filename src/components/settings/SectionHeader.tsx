interface SectionHeaderProps {
  title: string;
  id?: string;
}

export function SectionHeader({ title, id }: SectionHeaderProps) {
  return (
    <h3
      id={id}
      className="text-[length:var(--text-sm)] font-semibold text-[var(--color-text-secondary)]"
    >
      {title}
    </h3>
  );
}
