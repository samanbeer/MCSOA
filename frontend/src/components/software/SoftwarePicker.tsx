import { Check } from 'lucide-react';
import type { SoftwareId, SoftwareInfo } from '../../types';
import { PixelArt } from '../PixelArt';

const COLORS: Record<string, string> = {
  g: '#6cc04a', G: '#4a9430', b: '#9a6a3f', B: '#74492a',
  w: '#ffffff', l: '#c9d3e0', s: '#93a1b5', e: '#5b8def',
  c: '#ead9b0', C: '#cdb684', k: '#a58a58',
  o: '#f7941d', O: '#d06f0c', y: '#ffc069',
  a: '#8d98a8', A: '#5c6675', d: '#39414e',
};

const ICONS: Record<SoftwareId, string[]> = {
  vanilla: [
    'gggggggggg', 'gGgggGgggg', 'GggGggggGg', 'GbGGbGgGGb', 'bbBbbbGbbb',
    'bbbbbbbbBb', 'bBbbBbbbbb', 'bbbbbbbbbb', 'bbbBbbbBbb', 'BBBBBBBBBB',
  ],
  paper: [
    '.wwwwwl...', '.wwwwwll..', '.wwwwwlll.', '.weeewwww.', '.wwwwwwww.',
    '.weeeeeew.', '.wwwwwwww.', '.weeeeeew.', '.wwwwwwww.', '.ssssssss.',
  ],
  fabric: [
    '..cccccc..', '.cCcCcCcc.', 'ccCcCcCcCc', 'cCcCcCcCcC', 'ccCcCcCcCc',
    'cCcCcCcCcC', 'ccCcCcCcCc', 'kCcCcCcCck', '.kkcCcCkk.', '...kkkk...',
  ],
  neoforge: [
    '..........', 'yooooooooo', '.ooooooooO', '..OoooooO.', '....ooO...',
    '....ooO...', '...ooooO..', '..ooooooO.', '..OOOOOOO.', '..........',
  ],
  forge: [
    '..........', 'laaaaaaaaa', '.aaaaaaaaA', '..AaaaaaA.', '....aaA...',
    '....aaA...', '...aaaaA..', '..aaaaaaA.', '..ddddddd.', '..........',
  ],
  pumpkin: [
    '....GG....', '....G.....', '.ooyooooo.', 'ooyooOooOo', 'oyoooOooOo',
    'oyooOoooOo', 'oyooOoooOo', 'ooooOooOoo', 'OooooOooOO', '.OOOOOOOO.',
  ],
};

export function SoftwareIcon({ id, size = 3 }: { id: SoftwareId; size?: number }) {
  return (
    <span className="software-icon">
      <PixelArt rows={ICONS[id]} colors={COLORS} size={size} />
    </span>
  );
}

interface SoftwarePickerProps {
  catalog: SoftwareInfo[];
  value: string;
  /** Installed right now. */
  current?: SoftwareId;
  disabled?: boolean;
  /** One below another, for narrow windows. */
  compact?: boolean;
  onSelect: (id: SoftwareId) => void;
}

export function SoftwarePicker({
  catalog,
  value,
  current,
  disabled,
  compact,
  onSelect,
}: SoftwarePickerProps) {
  const groups = [
    { title: 'Without mods', items: catalog.filter((s) => !s.supportsMods) },
    { title: 'For mods and modpacks', items: catalog.filter((s) => s.supportsMods) },
  ];
  return (
    <div className={`software-picker ${compact ? 'compact' : ''}`} role="radiogroup" aria-label="Server type">
      {groups.map(({ title, items }) => (
        <div key={title} className="software-group">
          <div className="software-group-title">{title}</div>
          <div className="software-options">
            {items.map((s) => {
              const selected = s.id === value;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`software-option ${selected ? 'selected' : ''}`}
                  disabled={disabled}
                  onClick={() => onSelect(s.id)}
                >
                  <SoftwareIcon id={s.id} />
                  <span className="software-option-text">
                    <span className="software-option-name">
                      <span>{s.name}</span>
                      <span className={`software-badge ${badgeTone(s, current)}`}>
                        {s.id === current ? 'Active' : s.badge}
                      </span>
                    </span>
                    <span className="software-option-desc">{s.description}</span>
                  </span>
                  <span className="software-check">{selected && <Check size={13} strokeWidth={3.5} />}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function badgeTone(s: SoftwareInfo, current?: SoftwareId): string {
  if (s.id === current || s.recommended || s.badge === 'Recommended') return 'green';
  return s.id === 'pumpkin' ? 'orange' : '';
}
