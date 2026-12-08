"""The OLT's ML traffic classifiers: Random Forest, KNN, and SVM from the paper's case study."""
from __future__ import annotations

import pickle
import time
from functools import lru_cache
from pathlib import Path

import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from .config import ML_MODELS

FEATURES = ["packet_size_bytes", "packets_per_sec", "traffic_rate_mbps"]
TARGET = "traffic_type"
DATA_PATH = Path(__file__).resolve().parents[2] / "data" / "pon_synthetic_dataset_50000_overlap.csv"
CACHE_PATH = Path(__file__).resolve().parent / ".model_cache_v1.pkl"


def _build_models() -> dict[str, object]:
    """Instantiate the three supervised classifiers with the paper's exact hyperparameters."""
    return {
        "Random Forest": RandomForestClassifier(
            n_estimators=120, max_depth=6, min_samples_split=20, min_samples_leaf=10,
            max_features="sqrt", random_state=42, n_jobs=-1,
        ),
        "KNN": Pipeline([
            ("scaler", StandardScaler()),
            ("knn", KNeighborsClassifier(n_neighbors=7)),
        ]),
        "SVM": Pipeline([
            ("scaler", StandardScaler()),
            ("svm", SVC(kernel="rbf", C=0.3, gamma="scale", class_weight="balanced", random_state=42)),
        ]),
    }


@lru_cache(maxsize=1)
def load_and_train_all(data_path: str = str(DATA_PATH)):
    """Train Random Forest, KNN, and SVM on the 70/30 stratified split (seed 42).

    Returns (models_dict, test_df, offline_metrics_df).
    Simulated flows are drawn only from test_df, so no classifier ever sees a training flow.
    """
    data_file = Path(data_path)
    src_mtime = data_file.stat().st_mtime if data_file.exists() else None
    if data_path == str(DATA_PATH) and CACHE_PATH.exists():
        try:
            with CACHE_PATH.open("rb") as f:
                cached = pickle.load(f)
            if cached.get("mtime") == src_mtime:
                return cached["models"], cached["test_df"], cached["offline_metrics"]
        except Exception:
            pass

    data = pd.read_csv(data_path)
    train_df, test_df = train_test_split(
        data, test_size=0.30, stratify=data[TARGET], random_state=42)
    X_train, y_train = train_df[FEATURES], train_df[TARGET]
    X_test, y_test = test_df[FEATURES], test_df[TARGET]

    models = _build_models()
    rows = []
    for name in ML_MODELS:
        clf = models[name]
        t0 = time.perf_counter()
        clf.fit(X_train, y_train)
        train_s = time.perf_counter() - t0

        t0 = time.perf_counter()
        y_pred = clf.predict(X_test)
        infer_ms = (time.perf_counter() - t0) / len(X_test) * 1000.0

        size_kb = len(pickle.dumps(clf)) / 1024.0
        rows.append({
            "model": name,
            "offline_accuracy": float(accuracy_score(y_test, y_pred)),
            "offline_weighted_f1": float(f1_score(y_test, y_pred, average="weighted")),
            "train_time_s": train_s,
            "inference_ms_per_sample": infer_ms,
            "model_size_kb": size_kb,
        })

    test_out = test_df.reset_index(drop=True)
    metrics_df = pd.DataFrame(rows)
    if data_path == str(DATA_PATH):
        try:
            with CACHE_PATH.open("wb") as f:
                pickle.dump({
                    "mtime": src_mtime,
                    "models": models,
                    "test_df": test_out,
                    "offline_metrics": metrics_df,
                }, f)
        except Exception:
            pass

    return models, test_out, metrics_df


@lru_cache(maxsize=1)
def load_and_train(data_path: str = str(DATA_PATH)):
    """Backward-compatible helper returning (RandomForest_model, test_df)."""
    models, test_df, _ = load_and_train_all(data_path)
    return models["Random Forest"], test_df
