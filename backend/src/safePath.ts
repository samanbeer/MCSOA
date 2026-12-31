import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves a name that must denote a direct child of `root`. Anything else ("..", ".", or a
 * name with a separator hidden in it) is refused instead of being cleaned up, because a cleaned
 * name can still point at `root` itself or its parent.
 */
export function resolveChild(root: string, name: string): string {
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) {
    throw new Error('Invalid name');
  }
  return path.join(path.resolve(root), name);
}

/** Resolves a relative path that must stay strictly inside `root`. */
export function resolveInside(root: string, rel: string): string {
  const base = path.resolve(root);
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep)) throw new Error('Path is outside the server folder');
  return full;
}

/**
 * Refuses a path that leaves `root` through a symbolic link. The other checks only look at the
 * text of a path, while reading and writing follow links.
 */
export function assertNoLinkOutside(root: string, full: string): void {
  let existing = full;
  while (!fs.existsSync(existing)) {
    // A link to something missing does not "exist", yet writing to it creates its target
    if (fs.lstatSync(existing, { throwIfNoEntry: false })) break;
    existing = path.dirname(existing);
  }
  const base = fs.realpathSync(root);
  let real: string;
  try {
    real = fs.realpathSync(existing);
  } catch {
    throw new Error('Path is a broken link');
  }
  if (real !== base && !real.startsWith(base + path.sep)) {
    throw new Error('Path leads outside the server folder');
  }
}
