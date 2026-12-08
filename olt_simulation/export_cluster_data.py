"""Traffic-class clusters in feature space, for the web dashboard's Traffic clusters view.

Writes dashboard/public/data/clusters.json (a stratified sample of points, per-class
density curves and summary statistics) and copies the notebook's cluster figures,
resized for the web, to dashboard/public/figures/. Run from this folder:

    python export_cluster_data.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image
from scipy.stats import gaussian_kde

from pon_sim import CLASSES
from pon_sim.classifier import DATA_PATH, FEATURES, TARGET

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(__file__).parent / "dashboard" / "public"
PER_CLASS = 600
FIGURES = {  # source file -> caption
    "scatter_packet_size_vs_rate.png": "Packet size against traffic rate",
    "scatter_packets_vs_rate.png": "Packet rate against traffic rate",
    "pairplot_features.png": "Pairwise feature plot",
    "feature_distributions_by_class.png": "Feature distributions by class",
}


def main():
    data = pd.read_csv(DATA_PATH)
    rng = np.random.default_rng(42)
    sample, density, stats = [], {}, {}
    for c in CLASSES:
        d = data[data[TARGET] == c]
        idx = rng.choice(len(d), size=min(PER_CLASS, len(d)), replace=False)
        for row in d.iloc[idx][FEATURES].itertuples(index=False):
            sample.append([CLASSES.index(c), round(row[0], 1), round(row[1], 1), round(row[2], 3)])
        stats[c] = {f: {"mean": round(float(d[f].mean()), 3), "std": round(float(d[f].std()), 3)} for f in FEATURES}
        stats[c]["count"] = int(len(d))

    for f in FEATURES:
        lo, hi = float(data[f].quantile(0.001)), float(data[f].quantile(0.999))
        pad = (hi - lo) * 0.05
        xs = np.linspace(max(0.0, lo - pad), hi + pad, 160)
        density[f] = {"x": [round(float(v), 4) for v in xs],
                      **{c: [round(float(v), 7) for v in gaussian_kde(data.loc[data[TARGET] == c, f])(xs)] for c in CLASSES}}

    (OUT / "data").mkdir(parents=True, exist_ok=True)
    (OUT / "data" / "clusters.json").write_text(json.dumps({
        "features": FEATURES, "classes": CLASSES, "perClass": PER_CLASS, "total": int(len(data)),
        "points": sample, "density": density, "stats": stats,
        "figures": [{"file": f"figures/{Path(k).stem}.png", "caption": v} for k, v in FIGURES.items()],
    }, separators=(",", ":")))

    fig_dir = OUT / "figures"
    fig_dir.mkdir(exist_ok=True)
    for name in FIGURES:
        img = Image.open(ROOT / "run" / "figures" / name).convert("RGB")
        if img.width > 1800:
            img = img.resize((1800, round(img.height * 1800 / img.width)), Image.LANCZOS)
        img.save(fig_dir / name, optimize=True)
        print("figure", name, img.size, (fig_dir / name).stat().st_size // 1024, "KB")
    print("wrote clusters.json with", len(sample), "points")


if __name__ == "__main__":
    main()
