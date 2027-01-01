import type { ConsolePart } from './types.js';

/** Colours and cursor movements for a terminal, which the web console would show as text. */
const TERMINAL_CODES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\^_])/g;
const STYLE_CODE = /\x1b\[([\d;:]*)m/;

/** The 16 basic colours, as Minecraft shows them. */
const BASIC = [
  0x000000, 0xaa0000, 0x00aa00, 0xffaa00, 0x0000aa, 0xaa00aa, 0x00aaaa, 0xaaaaaa,
  0x555555, 0xff5555, 0x55ff55, 0xffff55, 0x5555ff, 0xff55ff, 0x55ffff, 0xffffff,
];

/** Lowest brightness that is still readable on the dark console. */
const MIN_BRIGHTNESS = 115;

export function cleanConsoleLine(raw: string): string {
  return raw.replace(TERMINAL_CODES, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
}

function toCss(r: number, g: number, b: number): string {
  const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = brightness < MIN_BRIGHTNESS ? (MIN_BRIGHTNESS - brightness) / (255 - brightness) : 0;
  const hex = [r, g, b].map((v) => Math.round(v + (255 - v) * mix).toString(16).padStart(2, '0'));
  return `#${hex.join('')}`;
}

function indexedColor(index: number): string {
  if (index < 16) {
    const rgb = BASIC[index];
    return toCss(rgb >> 16, (rgb >> 8) & 255, rgb & 255);
  }
  if (index >= 232) {
    const grey = 8 + (index - 232) * 10;
    return toCss(grey, grey, grey);
  }
  const level = (n: number) => (n === 0 ? 0 : 55 + n * 40);
  const cube = index - 16;
  return toCss(level(Math.floor(cube / 36)), level(Math.floor(cube / 6) % 6), level(cube % 6));
}

const isByte = (n: number | undefined): n is number => n !== undefined && n >= 0 && n <= 255;

type Style = Omit<ConsolePart, 'text'>;

function applyCodes(style: Style, codes: number[]): Style {
  let next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) delete next.bold;
    else if (code === 23) delete next.italic;
    else if (code === 24) delete next.underline;
    else if (code === 39) delete next.color;
    else if (code >= 30 && code <= 37) next.color = indexedColor(code - 30);
    else if (code >= 90 && code <= 97) next.color = indexedColor(code - 82);
    else if (code === 38 || code === 48) {
      // 5;n is a colour from the palette, 2;r;g;b an exact one. Backgrounds (48) are skipped
      const exact = codes[i + 1] === 2;
      const values = codes.slice(i + 2, i + (exact ? 5 : 3));
      if (code === 38 && values.length === (exact ? 3 : 1) && values.every(isByte)) {
        next.color = exact ? toCss(values[0], values[1], values[2]) : indexedColor(values[0]);
      }
      i += exact ? 4 : 2;
    }
  }
  return next;
}

/** Splits a line into coloured pieces; undefined when it has no colours. */
export function consoleParts(raw: string): ConsolePart[] | undefined {
  // Every odd item is the content of a style code
  const pieces = raw.split(STYLE_CODE);
  if (pieces.length === 1) return undefined;
  const parts: ConsolePart[] = [];
  let style: Style = {};
  pieces.forEach((piece, i) => {
    if (i % 2 === 1) {
      style = applyCodes(style, piece.split(/[;:]/).map(Number));
      return;
    }
    const text = cleanConsoleLine(piece);
    if (text) parts.push({ text, ...style });
  });
  return parts.some((p) => Object.keys(p).length > 1) ? parts : undefined;
}
