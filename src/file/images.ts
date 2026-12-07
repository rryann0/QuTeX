// Image figures' files (docs/SPEC.md, "Figure"): reading the image a figure
// names, and copying a picked, dropped or pasted image into figures/ beside
// the document. The app uses the Rust back end (src-tauri/src/images.rs); the
// page in a plain browser, for the checks in scripts/, uses the Vite server's
// copy of it (scripts/dev-images.ts), on the real disk.

import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { PICKABLE, copyExtension, extensionOf, tidyStem } from '../latex/image.ts';

// Where an image comes from: a file on disk (picked, or dropped from Finder),
// or bytes (pasted, or dropped in a plain browser) with the name they came
// under and whether they were pasted, which names them pasted-1, pasted-2 ….
export type ImageSource = { path: string } | { name: string; bytes: Uint8Array; pasted: boolean };

export const sourceName = (s: ImageSource) => ('path' in s ? s.path : s.name);

export interface ImageFiles {
  // The bytes of the image `path` names for the document at `doc`, with
  // `search` its \graphicspath folders. Throws MISSING when there is none.
  read(doc: string, path: string, search: string[]): Promise<Uint8Array>;
  // Copies the image into figures/: the path the figure names, and whether
  // that file was already there (nothing written).
  copyIn(doc: string, source: ImageSource): Promise<Imported>;
}

export interface Imported {
  path: string;
  existing: boolean;
}

export const MISSING = 'missing';

// The kind a pasted image's type stands for, as an extension.
const TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'application/pdf': 'pdf',
  'image/tiff': 'tiff',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

// A pasted or dropped File as a source: its name, or for a pasted image a
// name from its type.
export async function fileSource(file: File, pasted: boolean): Promise<ImageSource> {
  const ext = TYPES[file.type] ?? extensionOf(file.name);
  const name = pasted ? `pasted.${ext}` : file.name || `image.${ext}`;
  return { name, bytes: new Uint8Array(await file.arrayBuffer()), pasted };
}

// What the back end is told: the tidied name and the kinds.
function naming(s: ImageSource) {
  const name = sourceName(s);
  return { stem: 'bytes' in s && s.pasted ? 'pasted' : tidyStem(name), ext: copyExtension(name), kind: extensionOf(name), numbered: 'bytes' in s && s.pasted };
}

export const tauriImages: ImageFiles = {
  read: async (doc, path, search) => new Uint8Array(await invoke<ArrayBuffer>('read_image', { doc, path, search })),
  async copyIn(doc, source) {
    const n = naming(source);
    if ('path' in source) return invoke<Imported>('import_image', { doc, from: source.path, stem: n.stem, ext: n.ext });
    const headers = {
      'x-doc': encodeURIComponent(doc),
      'x-stem': encodeURIComponent(n.stem),
      'x-ext': encodeURIComponent(n.ext),
      'x-kind': encodeURIComponent(n.kind),
      'x-numbered': n.numbered ? 'yes' : 'no',
    };
    return invoke<Imported>('save_image', source.bytes, { headers });
  },
};

// The Open dialog for Image… and Replace….
export async function pickImageFile(): Promise<string | null> {
  const path = await open({ multiple: false, directory: false, filters: [{ name: 'Images', extensions: PICKABLE }] });
  return typeof path === 'string' ? path : null;
}

async function answer<T>(res: Response, as: 'json' | 'bytes'): Promise<T> {
  if (!res.ok) throw await res.text();
  return (as === 'json' ? await res.json() : new Uint8Array(await res.arrayBuffer())) as T;
}

export const devImages: ImageFiles = {
  async read(doc, path, search) {
    const q = new URLSearchParams({ doc, path, search: JSON.stringify(search) });
    return answer<Uint8Array>(await fetch(`/__qutex/image?${q}`), 'bytes');
  },
  async copyIn(doc, source) {
    const n = naming(source);
    if ('path' in source)
      return answer<Imported>(
        await fetch('/__qutex/image-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ doc, from: source.path, ...n }) }),
        'json',
      );
    const headers = {
      'content-type': 'application/octet-stream',
      'x-doc': encodeURIComponent(doc),
      'x-stem': encodeURIComponent(n.stem),
      'x-ext': encodeURIComponent(n.ext),
      'x-kind': encodeURIComponent(n.kind),
      'x-numbered': n.numbered ? 'yes' : 'no',
    };
    return answer<Imported>(await fetch('/__qutex/image-save', { method: 'POST', headers, body: source.bytes as BlobPart }), 'json');
  },
};
