#!/bin/zsh
# Compiles every .tex in public/sample with the installed TeX Live.
# Build files go to a scratch folder; only the PDFs land in public/sample.
set -e
export PATH="/Library/TeX/texbin:$PATH"
here=${0:A:h}
sample="$here/../public/sample"
build="${TMPDIR:-/tmp}/quantum-latex-mockup-build"
mkdir -p "$build"
cd "$sample"
for tex in *.tex; do
  f=${tex:r}
  latexmk -pdf -interaction=nonstopmode -halt-on-error -outdir="$build" "$tex" >/dev/null
  cp "$build/$f.pdf" "$sample/$f.pdf"
  echo "compiled $f.pdf"
done
