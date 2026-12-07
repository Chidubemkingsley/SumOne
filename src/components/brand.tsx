export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[11px] border border-line2 bg-panel2"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_15%,rgba(196,255,97,0.13),transparent_60%)]" />
      <svg
        viewBox="0 0 64 64"
        width={size * 0.72}
        height={size * 0.72}
        className="relative"
      >
        <path
          d="M14 42.5 26.5 30l8.5 8.5L50 21"
          fill="none"
          stroke="#c4ff61"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="14" cy="42.5" r="3.1" fill="#c4ff61" />
        <circle cx="35" cy="38.5" r="3.1" fill="#c4ff61" />
        <circle cx="50" cy="21" r="3.1" fill="#c4ff61" />
      </svg>
    </span>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark size={compact ? 32 : 38} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[18px] font-semibold tracking-[-0.045em] text-fg">
            SumOne
          </span>
          <span className="rounded border border-line2 px-1 py-[1px] font-mono text-[8px] font-medium uppercase tracking-[0.16em] text-faint">
            beta
          </span>
        </div>
        {!compact && (
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
            Probability integrity
          </p>
        )}
      </div>
    </div>
  );
}
