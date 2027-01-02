import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/*
 * Android 7 may still have a browser from 2016, which knows neither CSS grid nor "gap". This puts
 * margins and flexible boxes in their place, in a file that only such browsers load, before the
 * usual styles, so that margins set on purpose win. public/old-browser.js does the same for styles
 * written in components.
 */

interface Decl {
  type: string;
  prop: string;
  value: string;
  cloneBefore(overrides: { value: string }): void;
}
interface Rule {
  selector: string;
  nodes: Decl[];
  parent?: { type: string; name?: string; params?: string };
}
interface Layout {
  column: boolean;
  wrap: boolean;
  grid: boolean;
  gap: string;
}

/** Width of the columns of a grid, as the starting size of a flexible box. */
function columnWidth(template: string): string | null {
  const count = template.match(/repeat\((\d+),/);
  if (count) return `${Math.floor(100 / Number(count[1])) - 4}%`;
  const width = template.match(/minmax\(min\(100%, (\d+px)\)/);
  return width ? width[1] : null;
}

/** The value without what came after 2016: moving toolbars, notches and min(). */
function olderValue(value: string): string {
  return value
    .replace(/(\d)dvh\b/g, '$1vh')
    .replace(/env\([^,()]+(?:,\s*([^()]+))?\)/g, (_, fallback) => fallback ?? '0px')
    .replace(/^min\(([^,()]+),[^()]+\)$/, '$1');
}

export function oldBrowsers(): Plugin {
  let css = '';
  const layouts = new Map<string, Layout>();

  const fallbacks = (rule: Rule): string => {
    const get = (prop: string) =>
      rule.nodes.filter((n) => n.type === 'decl' && n.prop === prop).pop()?.value;
    const each = (suffix: string) => rule.selector.split(',').map((s) => s.trim() + suffix).join(', ');
    const own: string[] = [];
    const children: string[] = [];

    const display = get('display') ?? '';
    const before = layouts.get(rule.selector);
    const layout: Layout = { ...(before ?? { column: false, wrap: false, grid: false, gap: '0' }) };
    if (/grid/.test(display)) layout.grid = true;
    const direction = get('flex-direction');
    if (direction) layout.column = direction.startsWith('column');
    if (get('flex-wrap')) layout.wrap = get('flex-wrap') === 'wrap';
    layout.gap = get('gap') ?? layout.gap;

    if (get('place-items') === 'center') {
      own.push('flex-direction: column', 'align-items: center', 'justify-content: center');
    } else if (layout.grid) {
      const template = get('grid-template-columns');
      if (get('grid-auto-columns')) {
        children.push('flex: 1 1 0%', 'min-width: 0');
      } else if (template || /grid/.test(display)) {
        const width = template ? columnWidth(template) : null;
        layout.wrap = Boolean(width);
        layout.column = !width;
        own.push(...(width ? ['flex-direction: row', 'flex-wrap: wrap'] : ['flex-direction: column', 'flex-wrap: nowrap']));
        // In a column, the width of wider screens would become the height
        children.push(width ? `flex: 1 1 ${width}` : 'flex: none', 'min-width: 0');
      }
    }

    // Such a browser squeezes the content of a scrolling column instead of scrolling it
    if (layout.column && /auto|scroll/.test(get('overflow-y') ?? '')) children.push('flex-shrink: 0');

    let out = '';
    const changed =
      !before ||
      before.gap !== layout.gap ||
      before.column !== layout.column ||
      before.wrap !== layout.wrap;
    if (changed && (layout.gap !== '0' || (before && before.gap !== '0'))) {
      const [rowGap, columnGap = rowGap] = layout.gap.split(' ');
      // Takes back what the same elements got on wider screens
      if (before) children.push('margin: 0');
      if (layout.wrap) {
        if (before) children.pop();
        children.push(`margin: calc(${rowGap} / 2) calc(${columnGap} / 2)`);
      } else if (layout.column) {
        out += `${each(' > * + *')} { margin-top: ${rowGap}; }\n`;
      } else {
        out += `${each(' > * + *')} { margin-left: ${columnGap}; }\n`;
        // An icon followed by plain text, which no selector can reach
        out += `${each(' > svg:only-child')} { margin-right: ${columnGap}; }\n`;
      }
    }
    layouts.set(rule.selector, layout);

    if (children.length) out = `${each(' > *')} { ${children.join('; ')}; }\n${out}`;
    const inset = get('inset');
    if (inset) {
      const [top, right = top, bottom = top, left = right] = inset.split(' ');
      own.push(`top: ${top}`, `right: ${right}`, `bottom: ${bottom}`, `left: ${left}`);
    }
    if (own.length) out = `${rule.selector} { ${own.join('; ')}; }\n${out}`;
    return out;
  };

  return {
    name: 'old-browsers',
    apply: 'build',
    config: () => ({
      css: {
        postcss: {
          plugins: [
            {
              postcssPlugin: 'old-browsers',
              OnceExit(root) {
                css = '';
                root.walkRules((node) => {
                  const rule = node as unknown as Rule;
                  for (const decl of [...rule.nodes]) {
                    if (decl.type !== 'decl') continue;
                    const known = olderValue(decl.value);
                    if (known !== decl.value) decl.cloneBefore({ value: known });
                    if (decl.prop !== 'display') continue;
                    // Grid wins where it is known
                    if (decl.value === 'grid') decl.cloneBefore({ value: 'flex' });
                    if (decl.value === 'inline-grid') decl.cloneBefore({ value: 'inline-flex' });
                  }
                  const text = fallbacks(rule);
                  const { parent } = rule;
                  css += parent?.type === 'atrule' ? text && `@${parent.name} ${parent.params} {\n${text}}\n` : text;
                });
              },
            },
          ],
        },
      },
    }),
    generateBundle() {
      // Such a browser also frames whatever was tapped, as if it came from a keyboard
      const source = `button:focus, a:focus { outline: none; }\n${css}`;
      this.emitFile({ type: 'asset', fileName: 'old-browser.css', source });
    },
    transformIndexHtml: () => {
      const script = readFileSync(new URL('./public/old-browser.js', import.meta.url), 'utf-8');
      const version = createHash('sha256').update(script + css).digest('hex').slice(0, 8);
      const attrs = {
        nomodule: true,
        src: `/old-browser.js?v=${version}`,
        'data-css': `/old-browser.css?v=${version}`,
      };
      return [{ tag: 'script', attrs, injectTo: 'head-prepend' }];
    },
  };
}
