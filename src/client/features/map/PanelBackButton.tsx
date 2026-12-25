export function PanelBackButton({
  label,
  onClick,
  testId,
}: {
  label: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <div className="shrink-0 border-b border-[var(--altteul-surface-border)] px-3 py-1.5">
      <button
        type="button"
        onClick={onClick}
        data-testid={testId}
        className="flex min-h-11 max-w-full items-center gap-1.5 px-2 text-sm font-semibold text-[var(--altteul-primary-text)] hover:underline"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-4 w-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M10 3 5 8l5 5" />
        </svg>
        <span className="truncate">{label}</span>
      </button>
    </div>
  );
}
