// The circuits' pictures in their blocks (docs/SPEC.md, "Circuit"): each
// circuit compiled by TeX on a page of its own, apart from the document, so
// typing never waits on TikZ. A picture is kept until its circuit changes;
// the back end also keeps it on disk, so a circuit drawn once isn't compiled
// again after the app restarts. Two compile at a time, so a document full of
// circuits doesn't start a TeX for each at once.

export type Picture = { pdf: Uint8Array; seconds: number } | { error: string };

const AT_ONCE = 2;
const KEPT = 60; // pictures kept in memory, the least recently asked for going first

export class Pictures {
  private readonly made = new Map<string, Promise<Picture>>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly compile: (text: string) => Promise<Uint8Array>;

  constructor(compile: (text: string) => Promise<Uint8Array>) {
    this.compile = compile;
  }

  // The picture of `text` (a standalone document), compiled once.
  get(text: string): Promise<Picture> {
    let p = this.made.get(text);
    if (p) {
      this.made.delete(text); // to the end: most recently asked for
      this.made.set(text, p);
      return p;
    }
    p = this.run(text);
    this.made.set(text, p);
    for (const old of [...this.made.keys()].slice(0, Math.max(0, this.made.size - KEPT))) this.made.delete(old);
    return p;
  }

  private async run(text: string): Promise<Picture> {
    if (this.running >= AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    this.running++;
    const start = performance.now();
    try {
      const pdf = await this.compile(text);
      return { pdf, seconds: (performance.now() - start) / 1000 };
    } catch (e) {
      // Asked again later, it is tried again: TeX may have been installed since.
      queueMicrotask(() => this.made.delete(text));
      return { error: e instanceof Error ? e.message : String(e) };
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}
