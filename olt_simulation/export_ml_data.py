"""Learning curves and hold-out confusion matrices for the web dashboard's Models view.

Reproduces the case-study notebook (netbooks/PON_ML_case_study.ipynb) exactly:
the same three tuned models, the same 70/30 stratified split (seed 42), and
learning curves on the training split with 5-fold stratified CV, weighted F1
and 5 training sizes. Writes dashboard/public/data/ml.json. Run from this folder:

    python export_ml_data.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedKFold, learning_curve, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from pon_sim import CLASSES
from pon_sim.classifier import DATA_PATH, FEATURES, TARGET

OUT = Path(__file__).parent / "dashboard" / "public" / "data" / "ml.json"


def models():
    return {
        "KNN": Pipeline([("scaler", StandardScaler()), ("classifier", KNeighborsClassifier(n_neighbors=7))]),
        "Random Forest": RandomForestClassifier(
            n_estimators=120, max_depth=6, min_samples_split=20, min_samples_leaf=10,
            max_features="sqrt", random_state=42, n_jobs=-1),
        "SVM": Pipeline([("scaler", StandardScaler()),
                         ("classifier", SVC(kernel="rbf", C=0.3, gamma="scale", class_weight="balanced"))]),
    }


def rnd(a, d=4):
    return [round(float(v), d) for v in np.asarray(a).ravel()]


def main():
    data = pd.read_csv(DATA_PATH)
    X, y = data[FEATURES], data[TARGET]
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.30, random_state=42, stratify=y)
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

    out = {"classes": CLASSES, "trainSize": len(X_tr), "testSize": len(X_te), "models": {}}
    for name, model in models().items():
        sizes, tr, va = learning_curve(
            model, X_tr, y_tr, cv=cv, scoring="f1_weighted", n_jobs=-1,
            train_sizes=np.linspace(0.1, 1.0, 5), shuffle=True, random_state=42)
        model.fit(X_tr, y_tr)
        p_tr, p_te = model.predict(X_tr), model.predict(X_te)
        rep = classification_report(y_te, p_te, labels=CLASSES, output_dict=True, zero_division=0)
        out["models"][name] = {
            "learningCurve": {
                "sizes": [int(s) for s in sizes],
                "trainMean": rnd(tr.mean(axis=1)), "trainStd": rnd(tr.std(axis=1)),
                "valMean": rnd(va.mean(axis=1)), "valStd": rnd(va.std(axis=1)),
            },
            "trainAccuracy": round(accuracy_score(y_tr, p_tr), 4),
            "testAccuracy": round(accuracy_score(y_te, p_te), 4),
            "trainF1": round(f1_score(y_tr, p_tr, average="weighted"), 4),
            "testF1": round(f1_score(y_te, p_te, average="weighted"), 4),
            "confusion": confusion_matrix(y_te, p_te, labels=CLASSES).tolist(),
            "perClass": {c: {k: round(rep[c][k], 4) for k in ("precision", "recall", "f1-score")} for c in CLASSES},
        }
        m = out["models"][name]
        print(f"{name:14s} test acc {m['testAccuracy']:.4f}  test F1 {m['testF1']:.4f}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
