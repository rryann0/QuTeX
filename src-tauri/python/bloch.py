# QuTeX's Bloch sphere drawing (docs/SPEC.md, "Bloch sphere"): Qiskit's
# plot_bloch_vector run on a Bloch vector, saved as a PDF cropped to its ink.
#
#   python bloch.py <out.pdf> <x> <y> <z>
#
# The labels are drawn at font size 20 (Qiskit leaves them at matplotlib's
# 10, about 4.5 pt in a paper), and none may be cut off (his pick of
# 2026-12-06). matplotlib's tight crop measures 3D text before placing it and
# cut the top of |0> at 24 and above, so the sphere is drawn smaller inside the
# figure (its axes at 0.12 to 0.88), the figure is drawn once as a PNG, and
# the PDF is saved cropped to where that PNG has ink, with 4 pt to spare.
#
# The vector goes into the PDF's Subject, so QuTeX can tell which state a
# picture shows without drawing it again. The PDF carries no date, so the same
# vector gives the same bytes.
#
# Prints one line of JSON: {"ok": true} or {"error": "..."}.

import io
import json
import sys


def main():
    out, x, y, z = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.image as mpimg
    import numpy as np
    from matplotlib.transforms import Bbox
    from qiskit.visualization import plot_bloch_vector

    fig = plot_bloch_vector([x, y, z], font_size=20)
    fig.axes[0].set_position([0.12, 0.12, 0.76, 0.76])
    dpi = 200
    png = io.BytesIO()
    fig.savefig(png, format="png", dpi=dpi, facecolor="white")
    png.seek(0)
    pixels = mpimg.imread(png, format="png")
    ink = np.argwhere(pixels[:, :, :3].min(axis=2) < 0.97)
    if ink.size == 0:
        raise RuntimeError("Qiskit drew nothing.")
    (top, left), (bottom, right) = ink.min(axis=0), ink.max(axis=0) + 1
    height = pixels.shape[0]
    margin = 4 / 72  # inches
    box = Bbox.from_extents(
        left / dpi - margin,
        (height - bottom) / dpi - margin,
        right / dpi + margin,
        (height - top) / dpi + margin,
    )
    subject = "QuTeX Bloch vector %s %s %s" % (repr(x), repr(y), repr(z))
    fig.savefig(out, format="pdf", bbox_inches=box, metadata={"Subject": subject, "CreationDate": None})
    print(json.dumps({"ok": True}))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # what went wrong, for the block's note
        print(json.dumps({"error": "%s: %s" % (type(e).__name__, e)}))
