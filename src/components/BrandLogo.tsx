/**
 * Realcognita's mark — stacked layers inside a hexagon — drawn as SVG in a teal-to-green
 * gradient, so it is sharp at any size and in both themes.
 */
export function RealcognitaMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  const id = "rc-mark-gradient";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#17A398" />
          <stop offset="1" stopColor="#3DDC84" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
        {/* Hexagon */}
        <path d="M24 3.5 41.8 13.75v20.5L24 44.5 6.2 34.25v-20.5L24 3.5Z" />
        {/* Stacked layers */}
        <path d="M24 13.5 34.5 19.5 24 25.5 13.5 19.5 24 13.5Z" />
        <path d="M13.5 24 24 30l10.5-6" />
        <path d="M13.5 28.5 24 34.5l10.5-6" />
      </g>
    </svg>
  );
}

/** "REALCOGNITA" over "HR Admin Hub", beside the mark — the sign-in brand lockup. */
export function BrandLogo({ size = "md" }: { size?: "sm" | "md" }) {
  const mark = size === "sm" ? 34 : 46;
  return (
    <div className="flex items-center gap-3">
      <RealcognitaMark size={mark} className="shrink-0 drop-shadow-[0_4px_12px_rgba(23,163,152,0.35)]" />
      <div className="leading-none">
        <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-ink-muted">Realcognita</p>
        <p className={`font-premium font-bold tracking-tight text-ink ${size === "sm" ? "mt-1 text-lg" : "mt-1.5 text-2xl"}`}>
          HR Admin Hub
        </p>
      </div>
    </div>
  );
}
