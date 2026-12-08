# Credits

QuTeX is under the MIT license (`LICENSE`). It carries these programs and files from others. This file goes inside the app as `Contents/Resources/CREDITS.md`. Graphics and fonts are credited in `docs/ASSETS.md`.

## Tectonic 0.17.0

QuTeX's own TeX, used when no TeX is installed on the Mac or when Settings picks it, in the larger of QuTeX's two downloads (the smaller has no Tectonic). It is a program of its own inside the app, `Contents/MacOS/tectonic`, which QuTeX runs as it would run the installed TeX. It is the Tectonic Project's release `tectonic@0.17.0` for Apple chips, unchanged (`npm run tectonic` downloads it and checks its SHA-256).

- Tectonic: https://tectonic-typesetting.github.io. Its own code is under the MIT license, the Tectonic Project.
- Its PDF output comes from dvipdfmx, which is under the GNU General Public License, version 2 or later. So the program as a whole is distributed under that license. You may share it and change it under its terms; it comes with no warranty. Its source for this version: https://github.com/tectonic-typesetting/tectonic/tree/tectonic%400.17.0. The license: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html.
- Its typesetting engine comes from XeTeX and TeX (Donald Knuth, Jonathan Kew, Khaled Hosny and others), under their own free licenses.
- Libraries built into it:
  - ICU, the Unicode License v3, Unicode, Inc.
  - HarfBuzz, the MIT license ("Old MIT"), the HarfBuzz authors.
  - FreeType, the FreeType License. Portions of this software are copyright © The FreeType Project (https://freetype.org). All rights reserved.
  - graphite2, under the GNU LGPL 2.1 or later, the MPL 2.0 or the GNU GPL 2 or later, SIL International.
  - libpng 1.6.50, the PNG Reference Library License version 2, Cosmin Truta and others.
  - zlib, the zlib License, Jean-loup Gailly and Mark Adler.
  - bzip2, its BSD-style license, Julian Seward.
  - Rust crates under the MIT, Apache 2.0 and similar licenses, listed in its source's `Cargo.lock`.

## The TeX files Tectonic gets

Tectonic gets the TeX files a document needs from the internet the first time (TeX Live 2022, from the Tectonic Project's server), and keeps them in `~/Library/Caches/io.github.rryann0.qutex/tectonic`. Each carries its own license, most often the LaTeX Project Public License.

## quantikz2

`tikzlibraryquantikz2.code.tex` from quantikz 1.0.1, by Alastair Kay, under Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/). It ships with QuTeX, unchanged, because Tectonic's TeX files from 2022 have only quantikz's first version, and QuTeX's circuits use `\usetikzlibrary{quantikz2}`. Paper: arXiv:1809.03842.
