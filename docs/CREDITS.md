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

## Git, for Sync and Open from Git

Built into QuTeX's own program (since v0.5 step 6), through the `git2` crate 0.20.4 (MIT or Apache 2.0, Josh Triplett and Alex Crichton).

- libgit2 1.9.7 (https://libgit2.org): the GNU General Public License, version 2, with libgit2's linking exception, which allows it to be built into other programs and shared without that license reaching them. Its source for this version comes with the `libgit2-sys` crate 0.18.8. Parts it carries inside: xdiff (Davide Libenzi, GNU LGPL 2.1 or later), llhttp (MIT), PCRE2 (BSD 3-clause with the PCRE2 exception, Philip Hazel and the University of Cambridge) and SHA-1 collision detection (Marc Stevens and Dan Shumow, MIT).
- libssh2 1.11 (https://libssh2.org), for `ssh://` and `git@` addresses: its BSD 3-clause license, Sara Golemon, Daniel Stenberg and others.
- OpenSSL 3.6.3 (https://www.openssl.org), which libssh2 uses for its encryption: the Apache License 2.0, the OpenSSL Project. HTTPS goes through macOS's own Secure Transport, and zlib is macOS's own.
- The `security-framework` crate 3.7.0 (MIT or Apache 2.0, Steven Fackler and Kornel), which keeps logins in macOS's Keychain.

## The TeX files Tectonic gets

Tectonic gets the TeX files a document needs from the internet the first time (TeX Live 2022, from the Tectonic Project's server), and keeps them in `~/Library/Caches/io.github.rryann0.qutex/tectonic`. Each carries its own license, most often the LaTeX Project Public License.

## QuTeX's own Python

Downloaded only when asked (Download Python, or Download now in Settings), from where each is published, and kept in `~/Library/Application Support/io.github.rryann0.qutex/python`; QuTeX doesn't ship or host any of it. The files and their SHA-256 are listed in `src-tauri/python/own.json`. Each keeps its own license, and its license files stay with it on the Mac.

- CPython 3.14.11, as built by python-build-standalone (https://github.com/astral-sh/python-build-standalone): the PSF License 2.0.
- Qiskit 2.6.3 and Qiskit Aer 0.18.4 (https://github.com/Qiskit), rustworkx, stevedore and tzdata: Apache 2.0.
- matplotlib 3.11.2 (https://matplotlib.org): its own PSF-style license.
- numpy, scipy, contourpy, kiwisolver, dill, cycler and psutil: BSD 3-clause (numpy's wheel also has 0BSD, MIT, Zlib and CC0 parts). pillow: MIT-CMU. fonttools and pyparsing: MIT. typing_extensions: PSF 2.0. packaging and python-dateutil: Apache 2.0 or BSD.
- Libraries inside those packages: scipy carries GCC's runtime (libgfortran, libgcc_s: GPL 3 with the GCC Runtime Library Exception; libquadmath: LGPL 2.1); pillow carries libjpeg, libpng, libtiff, libwebp, freetype, harfbuzz, lcms2, openjpeg, libavif, brotli, xz, zlib-ng, libxcb and libXau, each under its own permissive license.

## quantikz2

`tikzlibraryquantikz2.code.tex` from quantikz 1.0.1, by Alastair Kay, under Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/). It ships with QuTeX, unchanged, because Tectonic's TeX files from 2022 have only quantikz's first version, and QuTeX's circuits use `\usetikzlibrary{quantikz2}`. Paper: arXiv:1809.03842.
