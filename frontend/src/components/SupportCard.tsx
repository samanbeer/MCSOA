/** Redirects to the donation page, so the platform can change without updating the apps. */
export const SUPPORT_URL = 'https://www.mcsoa.party/support';

/** Own pixel art: every character is one pixel, a dot is transparent. */
const COLORS: Record<string, string> = {
  k: '#2b1608',
  w: '#a9692c',
  l: '#c98a45',
  d: '#7d4a1c',
  i: '#150a04',
  s: '#d9dde3',
  g: '#8b929c',
  o: '#3a0508',
  r: '#e5242b',
  p: '#ff8f94',
  m: '#a3131a',
};

const HEART = [
  '.oo...oo.',
  'orro.orro',
  'orprorrro',
  'orrrrrrro',
  'orrrrrrmo',
  '.orrrrmo.',
  '..orrmo..',
  '...omo...',
  '....o....',
];

const CHEST_LID = [
  'kkkkkkkkkkkkkk',
  'kllllllllllllk',
  'kwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwk',
  'kddddddddddddk',
];

const CHEST_BASE = [
  'kiiiiiiiiiiiik',
  'kiiiiiiiiiiiik',
  'kiiiiiiiiiiiik',
  'kiiiiiiiiiiiik',
  'kkkkkkkkkkkkkk',
  'kllllllllllllk',
  'kwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwk',
  'kddddddddddddk',
  'kkkkkkkkkkkkkk',
];

const CHEST_LATCH = ['kkkk', 'kssk', 'ksgk', 'kkkk'];

function PixelArt({ rows, size, className }: { rows: string[]; size: number; className?: string }) {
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
            <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={COLORS[pixel]} />
          ),
        ),
      )}
    </svg>
  );
}

export function SupportCard() {
  return (
    <div className="support-card">
      <div className="support-scene" aria-hidden="true">
        <span className="support-cloud" />
        <span className="support-cloud second" />
        <div className="support-chest">
          <PixelArt rows={HEART} size={3} className="support-heart one" />
          <PixelArt rows={HEART} size={3} className="support-heart two" />
          <PixelArt rows={HEART} size={3} className="support-heart three" />
          <PixelArt rows={CHEST_BASE} size={4} className="support-chest-base" />
          <div className="support-chest-lid">
            <PixelArt rows={CHEST_LID} size={4} />
            <PixelArt rows={CHEST_LATCH} size={4} className="support-chest-latch" />
          </div>
        </div>
        <div className="support-grass" />
      </div>
      <div className="support-body">
        <div className="support-text">
          <div className="option-label">Enjoying MCSOA?</div>
          <div className="option-desc">
            Thank you for using it! If you like, you can help me keep the free public addresses
            running. €1 is more than enough, and it is perfectly fine if you would rather not.
          </div>
        </div>
        <a className="support-btn" href={SUPPORT_URL} target="_blank" rel="noreferrer">
          <PixelArt rows={HEART} size={2} className="support-btn-heart" />
          Support
        </a>
      </div>
    </div>
  );
}
