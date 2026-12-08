"""Precompute simulation scenarios as JSON for the web dashboard in ``dashboard/``.

The web front end cannot run the Python simulator, so this script runs a grid of
scenarios (offered load x fibre faults) plus a load sweep and writes compact JSON
to ``web/src/data/``. Run from this folder:

    python export_web_data.py            # full grid (several minutes, uses all cores)
    python export_web_data.py --quick    # one scenario, for development
"""
from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from pon_sim import CLASSES, SCHEMES, SimConfig, classifier_report, run_all

OUT = Path(__file__).parent / "dashboard" / "public" / "data"
LOADS = [0.8, 0.9, 1.0, 1.1]
# Fibre-fault presets: key -> (label, SimConfig overrides).
# "mix" gives each faulty ONU its own extra loss so all four optical states appear
# (seed 42: 26 OK, 1 low margin, 2 degraded, 3 LOS).
FAULT_PRESETS = {
    "0": ("None", {"faulty_onus": 0}),
    "3": ("3 ONUs", {"faulty_onus": 3}),
    "mix": ("All optical states", {"faulty_onus": 6, "fault_extra_db": [7.0, 10.0, 13.0, 16.0, 20.0, 24.0]}),
}
SWEEP_LOADS = [0.7, 0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2]
N_FRAMES = 90
OFFLINE_ACC = 0.8112


def r(x, d=3):
    """Round floats (and arrays) for compact JSON; NaN becomes None."""
    if isinstance(x, np.ndarray):
        return [r(v, d) for v in x.tolist()]
    if isinstance(x, (list, tuple)):
        return [r(v, d) for v in x]
    if isinstance(x, (float, np.floating)):
        return None if not np.isfinite(x) else round(float(x), d)
    if isinstance(x, np.integer):
        return int(x)
    if isinstance(x, np.bool_):
        return bool(x)
    return x


def records(df, d=3):
    return [{k: r(v, d) for k, v in row.items()} for row in df.to_dict("records")]


def cdf(delays, cls, n=120):
    d = delays[delays["class"] == cls]
    if d.empty:
        return []
    o = np.argsort(d["delay_ms"].to_numpy())
    x = d["delay_ms"].to_numpy()[o]
    cw = np.cumsum(d["weight"].to_numpy()[o])
    cw /= cw[-1]
    # Sample evenly in probability so the tails keep their shape.
    qs = np.linspace(0, 1, n)
    xi = x[np.minimum(np.searchsorted(cw, qs), len(x) - 1)]
    return [[r(max(a, 1e-3), 4), r(q, 4)] for a, q in zip(xi, qs)]


def scenario(load: float, faults: str) -> dict:
    cfg = SimConfig(target_load=load, **FAULT_PRESETS[faults][1])
    scn, res = run_all(cfg)
    acc, cm = classifier_report(scn)
    T = cfg.n_cycles
    step = max(1, T // N_FRAMES)
    idx = np.arange(0, T - step + 1, step)

    plant = scn.plant.copy()
    mix = (scn.flows.groupby(["onu", "traffic_type"]).size().unstack(fill_value=0)
           .reindex(index=plant["onu"], columns=CLASSES, fill_value=0))
    plant_rows = records(plant, 4)
    for row, ber in zip(plant_rows, plant["ber"].to_numpy()):
        row["mix"] = [int(mix.at[row["onu"], c]) for c in CLASSES]
        row["ber"] = float(f"{ber:.3e}")  # keep small BERs; plain rounding zeroes them

    tp_step = max(1, int(20 / cfg.cycle_ms))
    schemes = {}
    for s, res_s in res.items():
        served = res_s.served_by_class * 8 / cfg.cycle_s / 1e6
        tp = np.stack([served[i:i + tp_step].mean(axis=0) for i in range(0, T, tp_step)])
        grant = np.stack([res_s.grant_onu[i:i + step].mean(axis=0) for i in idx]) * 8 / cfg.cycle_s / 1e6
        q_kb = res_s.backlog_onu_class[idx] / 1024
        pf = res_s.per_flow
        schemes[s] = {
            "summary": {k: r(v) for k, v in res_s.summary.items() if k != "scheme"},
            "perClass": records(res_s.per_class),
            "cdf": {c: cdf(res_s.delays, c) for c in CLASSES},
            "throughput": r(tp, 1),
            "frames": {"queueKb": r(q_kb, 1), "grantMbps": r(grant, 2)},
            "perFlow": records(pf[["flow", "onu", "class", "pred", "rate_mbps", "p95_delay_ms",
                                   "loss", "sla_ok"]], 3),
        }

    return {
        "id": f"L{load:.2f}-F{faults}",
        "load": load,
        "faults": faults,
        "config": {
            "nOnus": cfg.n_onus, "durationS": cfg.duration_s, "cycleMs": cfg.cycle_ms,
            "usableMbps": r(cfg.usable_mbps, 1), "bufferKb": cfg.onu_buffer_kb,
            "warmupMs": cfg.warmup_ms, "txPowerDbm": cfg.tx_power_dbm,
            "fiberLossDbPerKm": cfg.fiber_loss_db_per_km,
            "splitterDb": r(10 * np.log10(cfg.n_onus) + cfg.splitter_excess_db, 2),
            "connectorDb": cfg.connector_loss_db, "rxSensitivityDbm": cfg.rx_sensitivity_dbm,
            "faultExtraDb": cfg.fault_extra_db, "slaP95Ms": cfg.sla_p95_ms,
            "slaMaxLoss": cfg.sla_max_loss, "seed": cfg.seed,
        },
        "flows": len(scn.flows),
        "plant": plant_rows,
        "classifier": {
            "accuracy": r(acc, 4), "offline": OFFLINE_ACC,
            "confusion": cm.reindex(index=CLASSES, columns=CLASSES, fill_value=0).to_numpy().tolist(),
            "history": records(scn.acc_history, 4),
        },
        "frameTimesMs": r(idx * cfg.cycle_ms, 0),
        "throughputStepMs": tp_step * cfg.cycle_ms,
        "schemes": schemes,
    }


def sweep_point(args) -> list[dict]:
    load, faults = args
    _, res = run_all(SimConfig(target_load=load, duration_s=3.0, **FAULT_PRESETS[faults][1]))
    rows = []
    for s, res_s in res.items():
        pc = res_s.per_class.set_index("class")
        rows.append({"faults": faults, "load": load, "scheme": s,
                     **{k: r(v) for k, v in res_s.summary.items() if k != "scheme"},
                     **{f"sla_{c}": r(pc.at[c, "sla_ok_pct"]) for c in CLASSES}})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    grid = [(1.0, "0")] if a.quick else [(L, F) for F in FAULT_PRESETS for L in LOADS]
    sweep_grid = [] if a.quick else [(L, F) for F in FAULT_PRESETS for L in SWEEP_LOADS]
    with ProcessPoolExecutor(a.workers) as ex:
        scen = list(ex.map(scenario, *zip(*grid)))
        sweep = [row for rows in ex.map(sweep_point, sweep_grid) for row in rows]

    for s in scen:
        (OUT / f"scenario_{s['id']}.json").write_text(json.dumps(s, separators=(",", ":")))
        print("wrote", s["id"])
    index = {"classes": CLASSES, "schemes": SCHEMES, "loads": sorted({s["load"] for s in scen}),
             "faults": [{"key": k, "label": v[0]} for k, v in FAULT_PRESETS.items()
                        if any(s["faults"] == k for s in scen)], "ids": [s["id"] for s in scen],
             "sweep": sweep}
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print("wrote index with", len(sweep), "sweep rows")


if __name__ == "__main__":
    main()
