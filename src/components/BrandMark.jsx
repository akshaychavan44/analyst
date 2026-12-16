// AskSheet's own mark: a chat bubble with a small sheet (2 x 2 cells) inside,
// one cell lit in the accent colour. "Ask" + "Sheet" in one shape.
export const MARK_PATHS = {
  bubble: "M9 2h14a7 7 0 0 1 7 7v9a7 7 0 0 1-7 7H14.5l-6.2 4.6c-.66.49-1.6.02-1.6-.8V25A7 7 0 0 1 2 18V9a7 7 0 0 1 7-7Z",
  cells: [
    [8.5, 8, 6.5, 4.5],
    [17, 8, 6.5, 4.5],
    [8.5, 14.5, 6.5, 4.5],
  ],
  lit: [17, 14.5, 6.5, 4.5],
};

export function BrandMark({ size = 32, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d={MARK_PATHS.bubble} fill="#111110" />
      {MARK_PATHS.cells.map(([x, y, w, h]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="1.4" fill="#fff" />
      ))}
      <rect x={MARK_PATHS.lit[0]} y={MARK_PATHS.lit[1]} width={MARK_PATHS.lit[2]} height={MARK_PATHS.lit[3]} rx="1.4" fill="#7c82ee" />
    </svg>
  );
}

/** Mark plus the AskSheet name. */
export function BrandLogo({ size = 30, textClassName = "text-[22px]" }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
      <BrandMark size={size} />
      <span className={textClassName} style={{ fontWeight: 600, letterSpacing: "-0.03em", color: "#000" }}>
        Ask<span style={{ color: "#3d44e3" }}>Sheet</span>
      </span>
    </span>
  );
}
