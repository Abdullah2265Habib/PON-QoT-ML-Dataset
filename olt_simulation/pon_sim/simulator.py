"""End-to-end upstream PON simulation.

Per DBA cycle (default 1 ms):
  1. every ONU reports its per-flow (per-T-CONT) backlog to the OLT;
  2. the OLT's DBA turns the reports into grants;
  3. ONUs transmit granted bytes over their fibre; bit errors from the optical
     link budget corrupt part of them;
  4. new traffic arrives into the ONU buffers (overflow is dropped).

Data reported in cycle t only contains arrivals up to t-1, so the request-grant
loop costs at least one cycle. Per-byte queueing delay comes from the cumulative
arrival and departure curves of each flow (FIFO inside a flow).
"""
from __future__ import annotations

from dataclasses import dataclass, field
import time

import numpy as np
import pandas as pd
from sklearn.metrics import f1_score, precision_recall_fscore_support

from . import dba
from .classifier import FEATURES, load_and_train_all
from .config import CLASSES, ML_MODELS, ML_SCHEME_MAP, SCHEMES, SimConfig
from .optical import build_optical_plant, packet_error_rate
from .traffic import build_flows, generate_arrivals, measure_features


@dataclass
class Scenario:
    cfg: SimConfig
    plant: pd.DataFrame          # per-ONU optical state
    flows: pd.DataFrame          # per-flow descriptors, true and predicted class
    arr_bytes: np.ndarray        # F x T arrivals (bytes)
    measured: pd.DataFrame       # features the OLT measured over the whole run
    pred_history: np.ndarray     # n_checkpoints x F predicted class index (Random Forest)
    acc_history: pd.DataFrame    # online accuracy at each re-classification (Random Forest)
    pred_histories: dict[str, np.ndarray] = field(default_factory=dict)
    acc_histories: dict[str, pd.DataFrame] = field(default_factory=dict)
    online_infer_ms_per_sample: dict[str, float] = field(default_factory=dict)


@dataclass
class SchemeResult:
    scheme: str
    per_class: pd.DataFrame
    per_flow: pd.DataFrame
    summary: dict
    delays: pd.DataFrame                              # byte-weighted delay samples
    served_by_class: np.ndarray = field(repr=False)   # T x K, bytes served per true class
    backlog_onu_class: np.ndarray = field(repr=False) # T x N x K, bytes queued per ONU and class
    grant_onu: np.ndarray = field(repr=False)         # T x N, bytes granted per ONU


def build_scenario(cfg: SimConfig) -> Scenario:
    rng = np.random.default_rng(cfg.seed)
    models, test_df, _ = load_and_train_all()
    plant = build_optical_plant(cfg, rng)
    flows = build_flows(cfg, test_df, rng)
    arr_bytes, arr_pkts = generate_arrivals(cfg, flows, rng)

    # Online classification: first at warm-up, then re-classified every warm-up
    # period using everything observed so far, evaluated across all notebook models.
    idx = {c: i for i, c in enumerate(CLASSES)}
    y_true = flows["traffic_type"].to_numpy()
    W = cfg.warmup_cycles
    checkpoints = list(range(W, cfg.n_cycles + 1, W)) or [cfg.n_cycles]

    preds_by_model = {m: [] for m in ML_MODELS}
    acc_rows_by_model = {m: [] for m in ML_MODELS}
    infer_time_s = {m: 0.0 for m in ML_MODELS}

    for k in checkpoints:
        meas = measure_features(cfg, flows, arr_bytes, arr_pkts, rng, window_cycles=k)
        X_meas = meas[FEATURES]
        for m in ML_MODELS:
            t0 = time.perf_counter()
            p = models[m].predict(X_meas)
            infer_time_s[m] += time.perf_counter() - t0
            preds_by_model[m].append(np.array([idx[x] for x in p]))
            acc_rows_by_model[m].append({
                "time_ms": k * cfg.cycle_ms,
                "accuracy": float((p == y_true).mean()),
                "weighted_f1": float(f1_score(y_true, p, average="weighted", zero_division=0)),
            })

    measured = meas
    pred_histories = {m: np.vstack(preds_by_model[m]) for m in ML_MODELS}
    acc_histories = {m: pd.DataFrame(acc_rows_by_model[m]) for m in ML_MODELS}
    total_samples = len(checkpoints) * len(flows)
    online_infer_ms = {m: (infer_time_s[m] / max(total_samples, 1)) * 1000.0 for m in ML_MODELS}

    pred_history = pred_histories["Random Forest"]
    flows["pred_type"] = np.array(CLASSES)[pred_history[-1]]
    flows["pred_cls"] = pred_history[-1]
    flows["first_pred_type"] = np.array(CLASSES)[pred_history[0]]
    for m in ML_MODELS:
        flows[f"pred_type_{m}"] = np.array(CLASSES)[pred_histories[m][-1]]

    flows["fiber_km"] = plant["fiber_km"].to_numpy()[flows["onu"]]
    flows["onu_status"] = plant["status"].to_numpy()[flows["onu"]]
    flows["per"] = packet_error_rate(plant["ber"].to_numpy()[flows["onu"]],
                                     flows["packet_size_bytes"].to_numpy())
    return Scenario(
        cfg, plant, flows, arr_bytes, measured, pred_history, acc_histories["Random Forest"],
        pred_histories=pred_histories, acc_histories=acc_histories,
        online_infer_ms_per_sample=online_infer_ms,
    )


def _class_vector(scn: Scenario, scheme: str, t: int) -> np.ndarray:
    if scheme == "Oracle-QoS DBA":
        return scn.flows["cls"].to_numpy()
    # ML-QoS: unclassified flows ride the best-effort (web) T-CONT until warm-up ends,
    # then use the latest prediction from the corresponding ML model.
    k = t // scn.cfg.warmup_cycles - 1
    if k < 0:
        return np.full(len(scn.flows), CLASSES.index("web"))
    model_name = ML_SCHEME_MAP.get(scheme, "Random Forest")
    ph = scn.pred_histories.get(model_name, scn.pred_history)
    return ph[min(k, len(ph) - 1)]


def run_scheme(scn: Scenario, scheme: str) -> SchemeResult:
    cfg, fl = scn.cfg, scn.flows
    F, T, N, K = len(fl), cfg.n_cycles, cfg.n_onus, len(CLASSES)
    onu = fl["onu"].to_numpy()
    true_cls = fl["cls"].to_numpy()
    up = (fl["onu_status"] != "LOS").to_numpy()
    cap = cfg.bytes_per_cycle
    buf = cfg.onu_buffer_kb * 1024

    backlog = np.zeros(F)
    cumA = np.zeros((F, T)); cumD = np.zeros((F, T))
    a_run = np.zeros(F); d_run = np.zeros(F); dropped = np.zeros(F)
    served_by_class = np.zeros((T, K))
    backlog_onu_class = np.zeros((T, N, K), dtype=np.float32)
    grant_onu = np.zeros((T, N), dtype=np.float32)
    group = onu * K + true_cls

    for t in range(T):
        report = np.where(up, backlog, 0.0)
        if scheme == "Static TDMA":
            g = dba.static_tdma(report, onu, N, cap)
        elif scheme == "IPACT (class-blind)":
            g = dba.ipact_limited(report, onu, N, cap)
        else:
            g = dba.qos_priority(report, _class_vector(scn, scheme, t), cap, cfg.class_shares)
        served = np.minimum(g, report)
        backlog -= served
        d_run += served

        arr = scn.arr_bytes[:, t]
        onu_fill = np.bincount(onu, backlog + arr, N)
        onu_arr = np.bincount(onu, arr, N)
        excess = np.maximum(onu_fill - buf, 0.0)
        keep = 1.0 - np.divide(excess, onu_arr, out=np.zeros(N), where=onu_arr > 0)
        acc = arr * np.clip(keep, 0, 1)[onu]
        dropped += arr - acc
        backlog += acc
        a_run += acc

        cumA[:, t] = a_run
        cumD[:, t] = d_run
        served_by_class[t] = np.bincount(true_cls, served, K)
        backlog_onu_class[t] = np.bincount(group, backlog, N * K).reshape(N, K)
        grant_onu[t] = np.bincount(onu, served, N)

    return _collect(scn, scheme, cumA, cumD, dropped, served_by_class,
                    backlog_onu_class, grant_onu)


def _weighted_quantile(x, w, q):
    if len(x) == 0 or w.sum() <= 0:
        return np.nan
    o = np.argsort(x)
    cw = np.cumsum(w[o])
    return float(x[o][np.searchsorted(cw, q * cw[-1])])


def _collect(scn, scheme, cumA, cumD, dropped, served_by_class, backlog_onu_class, grant_onu):
    cfg, fl = scn.cfg, scn.flows
    F, T = cumA.shape
    prop = fl["fiber_km"].to_numpy() * 5e-3
    per = fl["per"].to_numpy()
    offered = scn.arr_bytes.sum(axis=1)
    sub = np.array([0.125, 0.375, 0.625, 0.875])     # split each departure chunk in 4

    rows, d_all, w_all, c_all = [], [], [], []
    for f in range(F):
        D = cumD[f]
        dep = np.diff(D, prepend=0.0)
        ts = np.nonzero(dep > 1e-9)[0]
        if len(ts):
            start = D[ts] - dep[ts]
            pts = start[:, None] + dep[ts][:, None] * sub[None, :]
            s = np.searchsorted(cumA[f], pts, side="left")
            dly = (ts[:, None] - s) * cfg.cycle_ms + prop[f]
            w = np.repeat(dep[ts][:, None] / 4, 4, axis=1)
            dly, w = dly.ravel(), w.ravel()
            mean_d = float(np.average(dly, weights=w))
            p95 = _weighted_quantile(dly, w, 0.95)
            chunk_d = dly.reshape(-1, 4).mean(axis=1)
            jitter = float(np.mean(np.abs(np.diff(chunk_d)))) if len(chunk_d) > 1 else 0.0
            d_all.append(dly); w_all.append(w); c_all.append(np.full(len(dly), fl["cls"].iat[f]))
        else:
            mean_d = p95 = np.nan
            jitter = np.nan
        sent = D[-1]
        delivered = sent * (1 - per[f])
        lost = dropped[f] + sent * per[f]
        loss = lost / offered[f] if offered[f] > 0 else 0.0
        target = cfg.sla_p95_ms[fl["traffic_type"].iat[f]]
        model_name = ML_SCHEME_MAP.get(scheme)
        pred_col = f"pred_type_{model_name}" if model_name and f"pred_type_{model_name}" in fl.columns else "pred_type"
        rows.append({
            "flow": f, "onu": int(fl["onu"].iat[f]), "class": fl["traffic_type"].iat[f],
            "pred": fl[pred_col].iat[f], "rate_mbps": fl["traffic_rate_mbps"].iat[f],
            "mean_delay_ms": mean_d, "p95_delay_ms": p95, "jitter_ms": jitter,
            "offered_mb": offered[f] / 1e6, "delivered_mb": delivered / 1e6,
            "loss": loss, "backlog_end_kb": (cumA[f, -1] - sent) / 1024,
            "sla_ok": bool(np.isfinite(p95) and p95 <= target and loss <= cfg.sla_max_loss),
        })
    per_flow = pd.DataFrame(rows)

    delays = pd.DataFrame({
        "delay_ms": np.concatenate(d_all) if d_all else np.array([]),
        "weight": np.concatenate(w_all) if w_all else np.array([]),
        "cls": np.concatenate(c_all) if c_all else np.array([], dtype=int),
    })
    delays["class"] = np.array(CLASSES)[delays["cls"].to_numpy().astype(int)]

    cls_rows = []
    for c in CLASSES:
        pf = per_flow[per_flow["class"] == c]
        dc = delays[delays["class"] == c]
        cls_rows.append({
            "class": c, "flows": len(pf),
            "offered_mbps": pf["offered_mb"].sum() * 8 / cfg.duration_s,
            "throughput_mbps": pf["delivered_mb"].sum() * 8 / cfg.duration_s,
            "mean_delay_ms": float(np.average(dc["delay_ms"], weights=dc["weight"])) if len(dc) else np.nan,
            "p95_delay_ms": _weighted_quantile(dc["delay_ms"].to_numpy(), dc["weight"].to_numpy(), 0.95),
            "p99_delay_ms": _weighted_quantile(dc["delay_ms"].to_numpy(), dc["weight"].to_numpy(), 0.99),
            "jitter_ms": pf["jitter_ms"].mean(),
            "loss_pct": 100 * (pf["offered_mb"].sum() - pf["delivered_mb"].sum()
                               - (pf["backlog_end_kb"].sum() * 1024 / 1e6)) / max(pf["offered_mb"].sum(), 1e-12),
            "sla_target_ms": cfg.sla_p95_ms[c],
            "sla_ok_pct": 100 * pf["sla_ok"].mean() if len(pf) else np.nan,
        })
    per_class = pd.DataFrame(cls_rows)

    total_served = served_by_class.sum()
    summary = {
        "scheme": scheme,
        "utilization_pct": 100 * total_served / (cfg.bytes_per_cycle * T),
        "throughput_mbps": per_flow["delivered_mb"].sum() * 8 / cfg.duration_s,
        "offered_mbps": per_flow["offered_mb"].sum() * 8 / cfg.duration_s,
        "mean_delay_ms": float(np.average(delays["delay_ms"], weights=delays["weight"])) if len(delays) else np.nan,
        "gaming_p95_ms": per_class.set_index("class").at["gaming", "p95_delay_ms"],
        "sla_ok_pct": 100 * per_flow["sla_ok"].mean(),
        "loss_pct": float(per_class["loss_pct"].mul(per_class["offered_mbps"]).sum()
                          / max(per_class["offered_mbps"].sum(), 1e-12)),
    }
    return SchemeResult(scheme, per_class, per_flow, summary, delays,
                        served_by_class, backlog_onu_class, grant_onu)


def classifier_report(scn: Scenario, model_name: str = "Random Forest") -> tuple[float, pd.DataFrame]:
    """Online accuracy and confusion matrix (rows = true, cols = predicted)."""
    fl = scn.flows
    col = f"pred_type_{model_name}" if f"pred_type_{model_name}" in fl.columns else "pred_type"
    acc = float((fl["traffic_type"] == fl[col]).mean())
    cm = pd.crosstab(pd.Categorical(fl["traffic_type"], CLASSES),
                     pd.Categorical(fl[col], CLASSES),
                     rownames=["true"], colnames=["predicted"], dropna=False)
    return acc, cm


def all_classifier_reports(scn: Scenario):
    """Return (summary_df, cms_dict, per_class_df) across Random Forest, KNN, and SVM."""
    _, _, offline_df = load_and_train_all()
    offline_map = offline_df.set_index("model")
    y_true = scn.flows["traffic_type"].to_numpy()

    cms = {}
    sum_rows = []
    cls_rows = []
    for m in ML_MODELS:
        acc, cm = classifier_report(scn, m)
        cms[m] = cm
        y_pred = scn.flows[f"pred_type_{m}"].to_numpy()
        wf1 = float(f1_score(y_true, y_pred, average="weighted", zero_division=0))
        off = offline_map.loc[m]
        sum_rows.append({
            "Model": m,
            "Online Accuracy": acc,
            "Online Weighted F1": wf1,
            "Offline Test Accuracy": float(off["offline_accuracy"]),
            "Offline Weighted F1": float(off["offline_weighted_f1"]),
            "Live Inference (ms/sample)": scn.online_infer_ms_per_sample.get(m, np.nan),
            "Model Size (KB)": float(off["model_size_kb"]),
        })

        prec, rec, f1c, sup = precision_recall_fscore_support(
            y_true, y_pred, labels=CLASSES, zero_division=0
        )
        for i, c in enumerate(CLASSES):
            cls_rows.append({
                "Model": m,
                "Class": c,
                "Precision": float(prec[i]),
                "Recall": float(rec[i]),
                "F1-Score": float(f1c[i]),
                "Support": int(sup[i]),
            })

    return pd.DataFrame(sum_rows), cms, pd.DataFrame(cls_rows)


def run_all(cfg: SimConfig, schemes=SCHEMES):
    scn = build_scenario(cfg)
    return scn, {s: run_scheme(scn, s) for s in schemes}
