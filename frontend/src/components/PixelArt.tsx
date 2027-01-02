/** Own pixel art: every character is one pixel, a dot is transparent. */
export function PixelArt({
  rows,
  colors,
  size,
  className,
}: {
  rows: string[];
  colors: Record<string, string>;
  size: number;
  className?: string;
}) {
  const width = rows[0].length;
  return (
    <svg
      className={className}
      width={width * size}
      height={rows.length * size}
      viewBox={`0 0 ${width} ${rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {rows.flatMap((row, y) =>
        [...row].map((pixel, x) =>
          pixel === '.' ? null : (
            <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={colors[pixel]} />
          ),
        ),
      )}
    </svg>
  );
}
