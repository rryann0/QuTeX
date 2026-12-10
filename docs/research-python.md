# Python inside the app

Research for v0.5 step 5 (`docs/PLAN.md`): QuTeX's own Python, so Bloch spheres and Qiskit code work on a Mac without the user's own Python with Qiskit. The plan says how it ships, its size and the choice in Settings are settled with options and pictures first; this file holds the measurements behind them. Written 2026-12-09.

How to read the claims:

- "Measured here" means on this Mac (M4, macOS 27.2.1) on 2026-12-09. Sizes are in MB of 10^6 bytes, as Finder counts, from the files' own byte counts.
- The newest versions on 2026-12-09 were used: Python 3.14.11 from python-build-standalone release 20261208, Qiskit 2.6.3, Qiskit Aer 0.18.4, matplotlib 3.11.2, numpy 2.5.5, scipy 1.18.1.
- The downloaded Python itself was not run: Claude Code's auto mode refused it (twice), so nothing here comes from running it. Download sizes and sizes on disk come from the files. The timing of a first sphere comes from his conda Python (3.10.4 with Qiskit 2.2.1), set to start cold, and is marked as that stand-in.

## What QuTeX's own Python would be

- **Python**: python-build-standalone ([repo](https://github.com/astral-sh/python-build-standalone), [release 20261208](https://github.com/astral-sh/python-build-standalone/releases/tag/20261208)), the self-contained CPython builds Astral publishes and `uv` uses. The file is `cpython-3.14.11+20261208-aarch64-apple-darwin-install_only_stripped.tar.gz`, 23.7 MB, its SHA-256 (`a69f8476…bff657`) matching the release's `SHA256SUMS`. Python 3.15.3 is out too, and every package below has wheels for it; 3.14 has had a year of fixes.
- **Packages**: `qiskit` and `matplotlib` bring 15 more: scipy, numpy, pillow, fonttools, rustworkx, contourpy, kiwisolver, tzdata, packaging, pyparsing, dill, python-dateutil, stevedore, typing_extensions, cycler. `qiskit-aer` adds itself and psutil. All have wheels for Python 3.14 on Apple chips on PyPI ([qiskit 2.6.3](https://pypi.org/project/qiskit/2.6.3/), [qiskit-aer 0.18.4](https://pypi.org/project/qiskit-aer/0.18.4/), [matplotlib 3.11.2](https://pypi.org/project/matplotlib/3.11.2/), [scipy 1.18.1](https://pypi.org/project/scipy/1.18.1/)). Fetched here with pip's `download --only-binary=:all: --python-version 3.14 --platform macosx_…_arm64`, which picks the wheels without installing or running them.
- **Why Qiskit Aer**: QuTeX doesn't need it (its own simulator makes histograms), but Qiskit code pasted from tutorials often imports `qiskit_aer`, and it costs 2.25 MB to download and 7.0 MB on disk.

## Sizes (measured here)

| Part | Download | On disk |
| --- | --- | --- |
| Python 3.14.11, stripped | 23.7 MB | 64.3 MB |
| 17 wheels for Qiskit and matplotlib | 56.4 MB | 178.8 MB |
| of which scipy |  | 70.4 MB |
| of which Qiskit |  | 24.1 MB |
| of which matplotlib, numpy, fontTools, pillow |  | 23.0, 20.6, 16.7, 11.9 MB |
| Qiskit Aer and psutil | 2.25 MB | 7.0 MB |
| **All of it** | **82.4 MB** | 250.1 MB |
| Trimmed (below) |  | **206 MB** |
| Python's compiled files, written on first use |  | about 16 MB (stand-in) |

Trimmed means the packages' own test folders taken out (26.4 MB), and the parts of Python neither Qiskit nor matplotlib uses: Tk and Tcl, IDLE, the turtle demos, `ensurepip`, pip itself and pydoc's data. Nothing here has checked that Qiskit code still runs without them; the build step would.

The 206 MB packed as one file, for options 2 and 3 below (without Qiskit Aer, which adds about 2 MB packed):

| Packed as | Size |
| --- | --- |
| zip (macOS `ditto`, as the app's downloads are made) | 66.5 MB |
| tar.gz, gzip -9 | 64.0 MB |
| tar.zst, zstd -19 | 46.0 MB |
| tar.xz, xz -9 | 40.5 MB |

## Time (measured here)

- Downloading the Python and the 19 wheels from GitHub and PyPI: 80.1 MB in 12.2 s one at a time, 15.3 s eight at a time (this Mac's connection on 2026-12-09, about 50 Mbit/s).
- The first Bloch sphere on a Python that has never run matplotlib or Qiskit: 11.2 s, then 0.6 s for each one after. Stand-in: his conda Python with an empty matplotlib folder (`MPLCONFIGDIR`) and an empty folder for compiled files (`PYTHONPYCACHEPREFIX`), running QuTeX's own `bloch.py`. matplotlib says "Matplotlib is building the font cache" on that first run. So the app would do this warm-up once, right after the download ("setting up, once: about 10 seconds"), and the first sphere would take under a second like the rest.

## Ways to ship it

1. **Downloaded the first time it's needed, from where it's published.** The Python from python-build-standalone's GitHub releases, the wheels from PyPI, each file checked against a SHA-256 that ships inside QuTeX, so nothing else can be swapped in. The app unpacks the wheels itself (a wheel is a zip), so no pip runs on the user's Mac. 82 MB to download, about 12 s here; about 222 MB in `~/Library/Application Support/io.github.rryann0.qutex/`. The two downloads of QuTeX stay as they are (5.9 and 25.8 MiB zipped). No account of his is used. Costs: QuTeX goes online for a second thing, which changes the decision of 2026-12-05 that it goes online only for Tectonic's TeX files; two outside services (GitHub and PyPI) see the Mac's address when it downloads, as Tectonic's server already does; a new Qiskit means a new list of files and hashes in a QuTeX release.
2. **Downloaded the first time it's needed, as one file QuTeX makes.** The trimmed Python with its packages, packed with xz: about 43 MB, about 7 s here at the same speed, unpacked on the Mac. Hosted on QuTeX's GitHub releases page beside the app's downloads (decided 2026-12-07). Costs: as option 1, plus his GitHub account at every release that changes it (an upload), and QuTeX then hands out CPython, scipy's Fortran runtime and the rest itself, so their license texts go with it.
3. **Inside the app.** Nothing to download, works offline from the start. Costs: the download with TeX goes from a 25.8 MiB zip to about 91 MiB, and the app from 65.9 MiB on disk to about 262 MiB, for every user, whether or not they draw a Bloch sphere; or a third and fourth download (with and without TeX, each with and without Python). The app's own folder can't be written, so Python's compiled files would go to the cache folder. A downloaded, unsigned app's inner programs are flagged by macOS (quarantine); Tectonic's are too, and neither has been tried from a real download yet.

Ruled out:

- **Python in the page (Pyodide).** Pyodide 314.0.8's package list ([pyodide-lock.json](https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide-lock.json)) has numpy, scipy and matplotlib, but no qiskit, no rustworkx (which Qiskit needs) and no qutip. So it couldn't run Qiskit code, nor Qiskit's own Bloch sphere drawing.
- **Drawing spheres without Python.** Against his rule (decision of 2026-12-05): Bloch spheres come from Qiskit's or QuTiP's own plotting code.

## Licenses (from PyPI and the files)

- CPython: PSF License 2.0 (`lib/python3.14/LICENSE.txt` in the build).
- Qiskit, Qiskit Aer, rustworkx, stevedore, tzdata: Apache 2.0. numpy, scipy, contourpy, kiwisolver, dill, cycler, psutil: BSD 3-clause (numpy's wheel lists also 0BSD, MIT, Zlib and CC0 parts). matplotlib: its own PSF-style license. pillow: MIT-CMU. fonttools, pyparsing: MIT. typing_extensions: PSF 2.0. packaging, python-dateutil: Apache 2.0 or BSD.
- Libraries inside the wheels: scipy carries libgfortran, libquadmath and libgcc_s (GCC's runtime, GPL 3 with the GCC Runtime Library Exception; libquadmath LGPL 2.1); pillow carries libjpeg, libpng, libtiff, libwebp, freetype, harfbuzz, lcms2, openjpeg, libavif, brotli, xz, zlib-ng, libxcb and libXau, under their own permissive licenses, listed in its wheel.
- None stops QuTeX (MIT) from fetching or shipping them. With option 1 the user's Mac fetches them from their makers; with 2 and 3 QuTeX hands them out, so the license texts go in `docs/CREDITS.md` and inside the app.

## Measured once built (2026-12-09, round 2)

Option 1 built (his pick). On the real download through the dev server's copy and in the release app (scratch home):

- The download: about 11 s the first time here (82 MB), unpacking about 2 s.
- The setup run: 16 to 18 s, four runs. Of that, matplotlib listing the Mac's fonts is 9.5 s (`import matplotlib.pyplot` with an empty settings folder); importing numpy, scipy, Qiskit and Qiskit Aer from cold about 2 s; drawing the first sphere 0.8 s. The interface says "about 15 seconds".
- After it: each sphere 0.55 to 0.57 s, Qiskit code that makes a Bell pair 0.2 s.
- On disk once set up: 232.6 MB (shown as 233 MB before the download).
- The trimmed Python draws `bloch.py`'s sphere and runs `qiskit_code.py` (a Bell pair and Grover's two-qubit circuits, through the checks).

## Not checked yet

- Option 3's quarantine question, on a real download (option 3 wasn't picked).
- A Mac older than macOS 14, or with an Intel chip: QuTeX says it needs macOS 14 or an Apple chip before downloading anything; neither was tried.
