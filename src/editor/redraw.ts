import type { Node as PMNode } from '@tiptap/pm/model';
import type { Decoration } from '@tiptap/pm/view';

// Math shows its own LaTeX and what its decorations say (its numbers, the
// paper's commands), so it is drawn again only when one of those changed: a
// letter typed in a long paper would otherwise draw every formula again.
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a instanceof Map || b instanceof Map) return false;
  const [x, y] = [Object.entries(a), Object.entries(b)];
  return x.length === y.length && x.every(([k, v]) => k in b && same(v, (b as Record<string, unknown>)[k]));
};
interface Change {
  oldNode: PMNode;
  newNode: PMNode;
  oldDecorations: readonly Decoration[];
  newDecorations: readonly Decoration[];
  updateProps: () => void;
}
const specs = (d: readonly Decoration[]) => d.map((x) => x.spec as unknown);
export const redrawMath = (c: Change) => {
  if (c.oldNode !== c.newNode || !same(specs(c.oldDecorations), specs(c.newDecorations))) c.updateProps();
  return true;
};
