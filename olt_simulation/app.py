"""Streamlit front end for the end-to-end PON / OLT ML-DBA simulation.

Run from this folder:
    streamlit run app.py
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st

from pon_sim import (
    CLASSES,
    ML_MODELS,
    ML_SCHEME_MAP,
    SCHEMES,
    SimConfig,
    all_classifier_reports,
    classifier_report,
    run_all,
)
from pon_sim.classifier import FEATURES, load_and_train
from pon_sim.config import CLASS_COLORS

st.set_page_config(page_title="PON ML-DBA Simulator", page_icon="🔆", layout="wide")

SCHEME_COLORS = dict(zip(SCHEMES, ["#9E9E9E", "#F58518", "#4C78A8", "#B279A2", "#E45756", "#54A24B"]))
MODEL_COLORS = {"Random Forest": "#4C78A8", "KNN": "#B279A2", "SVM": "#E45756"}
STATUS_COLORS = {"OK": "#54A24B", "Low margin": "#EECA3B", "Degraded": "#F58518", "LOS": "#E45756"}


# ----------------------------------------------------------------------------
# Simulation (cached on the configuration)
# ----------------------------------------------------------------------------
@st.cache_data(show_spinner=False, max_entries=8)
def simulate(cfg_dict: dict):
    return run_all(SimConfig(**cfg_dict))


@st.cache_data(show_spinner=False, max_entries=4)
def sweep(cfg_dict: dict, loads: tuple):
    rows = []
    for L in loads:
        _, res = run_all(SimConfig(**{**cfg_dict, "target_load": L}))
        for s, r in res.items():
            pc = r.per_class.set_index("class")
            rows.append({"load": L, "scheme": s, **{k: v for k, v in r.summary.items() if k != "scheme"},
                         **{f"SLA {c} %": pc.at[c, "sla_ok_pct"] for c in CLASSES}})
    return pd.DataFrame(rows)


# ----------------------------------------------------------------------------
# Sidebar
# ----------------------------------------------------------------------------
st.sidebar.title("🔆 PON ML-DBA Simulator")
st.sidebar.caption("Upstream GPON: ONUs → splitter → OLT, with an ML traffic classifier "
                   "inside the OLT's bandwidth allocator.")
with st.sidebar.form("cfg"):
    st.subheader("Network")
    load = st.slider("Offered load (× usable capacity)", 0.60, 1.20, 1.00, 0.05)
    n_onus = st.select_slider("ONUs (split ratio)", [8, 16, 32, 64], value=32)
    duration = st.slider("Simulated time (s)", 1.0, 10.0, 5.0, 0.5)
    cycle = st.select_slider("DBA cycle (ms)", [0.5, 1.0, 2.0], value=1.0)
    buf = st.slider("ONU buffer (KB)", 64, 2048, 512, 64)
    st.subheader("ML classifier")
    warm = st.slider("Observation window / re-classify every (ms)", 100, 1000, 500, 100)
    st.subheader("Optical faults")
    faulty = st.slider("ONUs with fibre fault", 0, 8, 0)
    fault_db = st.slider("Extra attenuation on faulty ONUs (dB)", 2.0, 20.0, 12.0, 0.5)
    seed = st.number_input("Random seed", 0, 10_000, 42)
    st.form_submit_button("▶ Run simulation", type="primary", width="stretch")

cfg = SimConfig(target_load=load, n_onus=n_onus, duration_s=duration, cycle_ms=cycle,
                onu_buffer_kb=buf, warmup_ms=warm, faulty_onus=faulty,
                fault_extra_db=fault_db, seed=int(seed))
if warm >= duration * 1000:
    st.error("The observation window must be shorter than the simulated time.")
    st.stop()

with st.spinner(f"Simulating {cfg.n_cycles:,} DBA cycles × {len(SCHEMES)} schemes (RF, KNN, SVM + baselines)…"):
    scn, res = simulate(cfg.to_dict())
acc, cm = classifier_report(scn)
ml_sum_df, ml_cms, ml_per_cls_df = all_classifier_reports(scn)

# ----------------------------------------------------------------------------
# Header
# ----------------------------------------------------------------------------
st.title("End-to-end PON simulation with ML-based bandwidth allocation")
st.caption("Optical link budget → ONU queues → OLT DBA (4 schemes) → per-flow delay, "
           "loss and SLA. Traffic flows come from the paper's synthetic PON dataset "
           "(test split only).")
k = st.columns(5)
k[0].metric("Flows", len(scn.flows))
k[1].metric("Offered", f"{res[SCHEMES[0]].summary['offered_mbps']:.0f} Mbps")
k[2].metric("Usable capacity", f"{cfg.usable_mbps:.0f} Mbps")
k[3].metric("OLT classifier accuracy", f"{acc:.1%}", f"{acc - 0.8112:+.1%} vs offline")
k[4].metric("ONUs in LOS", int((scn.plant["status"] == "LOS").sum()))

tabs = st.tabs(["🌐 Network", "▶ Live animation", "📊 Results", "🤖 ML classifier",
                "📈 Load sweep", "ℹ️ How it works", "🖼️ Study figures"])


# ----------------------------------------------------------------------------
# Geometry helpers
# ----------------------------------------------------------------------------
def onu_xy(n):
    ang = np.linspace(-0.85, 0.85, n) * np.pi / 2
    return 1.2 + 2.0 * np.cos(ang), 2.0 * np.sin(ang)


OLT_XY, SPL_XY = (-1.6, 0.0), (0.2, 0.0)


def topology_base(plant):
    ox, oy = onu_xy(len(plant))
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=[OLT_XY[0], SPL_XY[0]], y=[0, 0], mode="lines",
                             line=dict(color="#555", width=6), hoverinfo="skip", showlegend=False))
    for i, r in plant.iterrows():
        fig.add_trace(go.Scatter(x=[SPL_XY[0], ox[i]], y=[0, oy[i]], mode="lines",
                                 line=dict(color=STATUS_COLORS[r["status"]], width=1.5,
                                           dash="dot" if r["status"] == "LOS" else "solid"),
                                 hoverinfo="skip", showlegend=False))
    return fig, ox, oy


def style_topology(fig, height=520):
    fig.add_annotation(x=OLT_XY[0], y=0.33, text="<b>OLT</b><br>DBA + ML", showarrow=False)
    fig.add_annotation(x=SPL_XY[0], y=0.3, text=f"1:{cfg.n_onus}<br>splitter", showarrow=False,
                       font=dict(size=10))
    fig.update_xaxes(visible=False, range=[-2.1, 3.6])
    fig.update_yaxes(visible=False, range=[-2.3, 2.3], scaleanchor="x")
    fig.update_layout(height=height, margin=dict(l=0, r=0, t=30, b=0),
                      plot_bgcolor="rgba(0,0,0,0)")
    return fig


# ----------------------------------------------------------------------------
# Tab 1: network
# ----------------------------------------------------------------------------
with tabs[0]:
    plant = scn.plant.copy()
    mix = (scn.flows.groupby(["onu", "traffic_type"]).size().unstack(fill_value=0)
           .reindex(index=plant["onu"], columns=CLASSES, fill_value=0))
    c1, c2 = st.columns([3, 2])
    with c1:
        fig, ox, oy = topology_base(plant)
        hover = [f"<b>ONU {r.onu}</b><br>fibre {r.fiber_km} km<br>Rx {r.rx_power_dbm} dBm "
                 f"(margin {r.margin_db} dB)<br>BER {r.ber:.1e}<br>status {r.status}<br>"
                 + " · ".join(f"{c} {mix.at[r.onu, c]}" for c in CLASSES)
                 for r in plant.itertuples()]
        fig.add_trace(go.Scatter(x=ox, y=oy, mode="markers+text", text=plant["onu"],
                                 textposition="middle right", textfont=dict(size=9),
                                 marker=dict(size=14, color=plant["status"].map(STATUS_COLORS),
                                             line=dict(color="#333", width=1)),
                                 hovertext=hover, hoverinfo="text", showlegend=False))
        fig.add_trace(go.Scatter(x=[OLT_XY[0]], y=[0], mode="markers", hoverinfo="skip",
                                 marker=dict(size=34, symbol="square", color="#333"),
                                 showlegend=False))
        st.plotly_chart(style_topology(fig), width="stretch")
        st.caption("Hover an ONU for its link budget and flow mix. "
                   + " · ".join(f"<span style='color:{v}'>■</span> {k}" for k, v in STATUS_COLORS.items()),
                   unsafe_allow_html=True)
    with c2:
        st.subheader("Upstream link budget")
        fb = go.Figure(go.Bar(x=plant["onu"], y=plant["rx_power_dbm"] - cfg.rx_sensitivity_dbm,
                              base=cfg.rx_sensitivity_dbm, marker_color=plant["status"].map(STATUS_COLORS),
                              hovertemplate="ONU %{x}<br>Rx %{y:.2f} dBm<extra></extra>"))
        fb.add_hline(cfg.rx_sensitivity_dbm, line_dash="dash", annotation_text="OLT sensitivity")
        fb.update_layout(height=280, margin=dict(l=0, r=0, t=10, b=0),
                         xaxis_title="ONU", yaxis_title="Received power (dBm)")
        st.plotly_chart(fb, width="stretch")
        st.markdown(
            f"Budget: **{cfg.tx_power_dbm} dBm** launch − fibre **{cfg.fiber_loss_db_per_km} dB/km** − "
            f"splitter **{10*np.log10(cfg.n_onus)+cfg.splitter_excess_db:.1f} dB** − connectors "
            f"**{cfg.connector_loss_db} dB**. BER from the Q-factor; LOS when the margin is below −4 dB.")
    with st.expander("ONU table"):
        st.dataframe(plant.join(mix, on="onu"), width="stretch", hide_index=True)

# ----------------------------------------------------------------------------
# Tab 2: animation
# ----------------------------------------------------------------------------
with tabs[1]:
    a1, a2 = st.columns([1, 1])
    scheme_anim = a1.selectbox("DBA scheme to animate", SCHEMES, index=2)
    n_frames = a2.slider("Frames", 40, 200, 100, 20)
    r = res[scheme_anim]
    T = cfg.n_cycles
    step = max(1, T // n_frames)
    idx = np.arange(0, T - step + 1, step)

    q_kb = r.backlog_onu_class[idx] / 1024                        # frames x N x K
    grant = np.stack([r.grant_onu[i:i + step].mean(axis=0) for i in idx])
    grant_mbps = grant * 8 / cfg.cycle_s / 1e6
    gmax = max(grant_mbps.max(), 1e-9)
    qmax = max(q_kb.sum(axis=2).max(), 1.0)

    st.subheader("Upstream traffic in the PON")
    st.caption("Dots travel from each ONU to the OLT. Dot size is the bandwidth the OLT "
               "granted that ONU; ONU marker size and colour show its queue.")
    plant = scn.plant
    fig, ox, oy = topology_base(plant)
    n_static = len(fig.data)
    phases = np.linspace(0, 1, 4, endpoint=False)

    def packet_positions(fi):
        xs, ys, ss = [], [], []
        for o in range(cfg.n_onus):
            if grant_mbps[fi, o] <= 0:
                continue
            for ph in phases:
                f = (ph + fi * 0.09) % 1.0           # position along ONU -> splitter -> OLT
                if f < 0.7:
                    u = f / 0.7
                    x = ox[o] + (SPL_XY[0] - ox[o]) * u
                    y = oy[o] + (0 - oy[o]) * u
                else:
                    u = (f - 0.7) / 0.3
                    x = SPL_XY[0] + (OLT_XY[0] - SPL_XY[0]) * u
                    y = 0
                xs.append(x); ys.append(y); ss.append(4 + 14 * grant_mbps[fi, o] / gmax)
        return xs, ys, ss

    def frame_traces(fi):
        qtot = q_kb[fi].sum(axis=1)
        xs, ys, ss = packet_positions(fi)
        return [
            go.Scatter(x=xs, y=ys, mode="markers", hoverinfo="skip", showlegend=False,
                       marker=dict(size=ss, color="#4C78A8", opacity=0.75)),
            go.Scatter(x=ox, y=oy, mode="markers", showlegend=False,
                       marker=dict(size=10 + 26 * np.sqrt(qtot / qmax), color=qtot, cmin=0, cmax=qmax,
                                   colorscale="YlOrRd", line=dict(color="#333", width=1),
                                   colorbar=dict(title="queue KB", thickness=10)),
                       hovertext=[f"ONU {o}: queue {qtot[o]:.0f} KB, grant {grant_mbps[fi, o]:.1f} Mbps"
                                  for o in range(cfg.n_onus)], hoverinfo="text"),
        ]

    for tr in frame_traces(0):
        fig.add_trace(tr)
    fig.add_trace(go.Scatter(x=[OLT_XY[0]], y=[0], mode="markers", hoverinfo="skip", showlegend=False,
                             marker=dict(size=34, symbol="square", color="#333")))
    dyn = [n_static, n_static + 1]
    fig.frames = [go.Frame(data=frame_traces(fi), traces=dyn, name=str(fi),
                           layout=go.Layout(title_text=f"t = {idx[fi] * cfg.cycle_ms:.0f} ms"))
                  for fi in range(len(idx))]
    slider = [dict(steps=[dict(method="animate", label=f"{idx[fi]*cfg.cycle_ms:.0f}",
                               args=[[str(fi)], dict(mode="immediate", frame=dict(duration=0, redraw=True),
                                                      transition=dict(duration=0))])
                          for fi in range(len(idx))],
                   currentvalue=dict(prefix="time (ms): "), pad=dict(t=30))]
    buttons = [dict(type="buttons", direction="left", x=0, y=1.08, showactive=False,
                    buttons=[dict(label="▶ Play", method="animate",
                                  args=[None, dict(frame=dict(duration=120, redraw=True),
                                                   transition=dict(duration=0), fromcurrent=True)]),
                             dict(label="⏸ Pause", method="animate",
                                  args=[[None], dict(frame=dict(duration=0, redraw=False), mode="immediate")])])]
    fig.update_layout(updatemenus=buttons, sliders=slider, title_text="t = 0 ms")
    st.plotly_chart(style_topology(fig, 600), width="stretch")

    st.subheader("ONU queues by service class")
    onus = np.arange(cfg.n_onus)
    qfig = go.Figure([go.Bar(x=onus, y=q_kb[0, :, c], name=cls, marker_color=CLASS_COLORS[cls])
                      for c, cls in enumerate(CLASSES)])
    qfig.frames = [go.Frame(data=[go.Bar(x=onus, y=q_kb[fi, :, c]) for c in range(len(CLASSES))],
                            name=str(fi), layout=go.Layout(title_text=f"t = {idx[fi]*cfg.cycle_ms:.0f} ms"))
                   for fi in range(len(idx))]
    qfig.update_layout(barmode="stack", height=380, yaxis=dict(range=[0, qmax * 1.05], title="queued KB"),
                       xaxis_title="ONU", updatemenus=buttons, sliders=slider, title_text="t = 0 ms",
                       margin=dict(t=60), legend=dict(orientation="h", y=-0.35))
    st.plotly_chart(qfig, width="stretch")

    st.subheader("Upstream throughput by true class")
    t_ms = np.arange(T) * cfg.cycle_ms
    sm = (pd.DataFrame(r.served_by_class * 8 / cfg.cycle_s / 1e6, columns=CLASSES)
          .rolling(max(1, int(20 / cfg.cycle_ms)), min_periods=1).mean())
    tf = go.Figure([go.Scatter(x=t_ms, y=sm[c], stackgroup="one", name=c, line=dict(width=0.5),
                               fillcolor=CLASS_COLORS[c], line_color=CLASS_COLORS[c]) for c in CLASSES])
    tf.add_hline(cfg.usable_mbps, line_dash="dash", annotation_text="usable capacity")
    tf.update_layout(height=320, xaxis_title="time (ms)", yaxis_title="Mbps", margin=dict(t=10))
    st.plotly_chart(tf, width="stretch")

# ----------------------------------------------------------------------------
# Tab 3: results
# ----------------------------------------------------------------------------
with tabs[2]:
    summ = pd.DataFrame([r.summary for r in res.values()]).set_index("scheme")
    st.subheader("Scheme comparison")
    st.dataframe(summ.rename(columns={
        "utilization_pct": "Utilisation %", "throughput_mbps": "Delivered Mbps",
        "offered_mbps": "Offered Mbps", "mean_delay_ms": "Mean delay ms",
        "gaming_p95_ms": "Gaming p95 ms", "sla_ok_pct": "Flows meeting SLA %",
        "loss_pct": "Loss %"}).style.format("{:.2f}"), width="stretch")

    c1, c2 = st.columns(2)
    with c1:
        f = go.Figure([go.Bar(name=s, x=CLASSES, marker_color=SCHEME_COLORS[s],
                              y=res[s].per_class.set_index("class").loc[CLASSES, "sla_ok_pct"])
                       for s in SCHEMES])
        f.update_layout(barmode="group", height=380, title="Flows meeting their SLA (%)",
                        yaxis_range=[0, 105], legend=dict(orientation="h", y=-0.2))
        st.plotly_chart(f, width="stretch")
    with c2:
        f = go.Figure([go.Bar(name=s, x=CLASSES, marker_color=SCHEME_COLORS[s],
                              y=res[s].per_class.set_index("class").loc[CLASSES, "p95_delay_ms"])
                       for s in SCHEMES])
        f.add_trace(go.Scatter(x=CLASSES, y=[cfg.sla_p95_ms[c] for c in CLASSES], mode="markers",
                               marker=dict(symbol="line-ew-open", size=40, color="black"),
                               name="SLA target"))
        f.update_layout(barmode="group", height=380, title="p95 upstream delay per class (ms, log)",
                        yaxis_type="log", legend=dict(orientation="h", y=-0.2))
        st.plotly_chart(f, width="stretch")

    c1, c2 = st.columns(2)
    with c1:
        cls_cdf = st.selectbox("Delay CDF for class", CLASSES, index=0)
        f = go.Figure()
        for s in SCHEMES:
            d = res[s].delays[res[s].delays["class"] == cls_cdf]
            if d.empty:
                continue
            o = np.argsort(d["delay_ms"].to_numpy())
            x = d["delay_ms"].to_numpy()[o]
            cw = np.cumsum(d["weight"].to_numpy()[o]); cw /= cw[-1]
            keep = np.unique(np.linspace(0, len(x) - 1, 600).astype(int))
            f.add_trace(go.Scatter(x=x[keep], y=cw[keep], name=s, line=dict(color=SCHEME_COLORS[s])))
        f.add_vline(cfg.sla_p95_ms[cls_cdf], line_dash="dash", annotation_text="SLA")
        f.update_layout(height=360, xaxis_type="log", xaxis_title="delay (ms)", yaxis_title="CDF",
                        legend=dict(orientation="h", y=-0.25), margin=dict(t=10))
        st.plotly_chart(f, width="stretch")
    with c2:
        st.markdown("**Per-class detail**")
        scheme_tbl = st.selectbox("Scheme", SCHEMES, index=2, key="tbl")
        st.dataframe(res[scheme_tbl].per_class.set_index("class").round(2), width="stretch")
        allpf = pd.concat([r.per_flow.assign(scheme=s) for s, r in res.items()])
        st.download_button("⬇ Per-flow results (CSV)", allpf.to_csv(index=False), "per_flow.csv")
        st.download_button("⬇ Summary (CSV)", summ.to_csv(), "summary.csv")

# ----------------------------------------------------------------------------
# Tab 4: ML classifier
# ----------------------------------------------------------------------------
with tabs[3]:
    st.subheader("Online confusion matrices (Random Forest, KNN, SVM)")
    cm_cols = st.columns(len(ML_MODELS))
    acc_map = ml_sum_df.set_index("Model")["Online Accuracy"].to_dict()
    for col, m in zip(cm_cols, ML_MODELS):
        with col:
            cm_m = ml_cms[m]
            f = go.Figure(go.Heatmap(z=cm_m.to_numpy(), x=CLASSES, y=CLASSES, colorscale="Blues",
                                     text=cm_m.to_numpy(), texttemplate="%{text}", showscale=False))
            f.update_layout(height=320, title=f"{m} (acc {acc_map[m]:.1%})",
                            xaxis_title="predicted", yaxis_title="true",
                            yaxis_autorange="reversed", margin=dict(l=10, r=10, t=40, b=10))
            st.plotly_chart(f, width="stretch")

    c1, c2 = st.columns(2)
    with c1:
        st.subheader("Accuracy vs observation time (all 3 models)")
        f = go.Figure()
        for m in ML_MODELS:
            ah = scn.acc_histories[m]
            f.add_trace(go.Scatter(x=ah["time_ms"], y=ah["accuracy"], mode="lines+markers",
                                   name=m, line=dict(color=MODEL_COLORS[m])))
        f.add_hline(0.8112, line_dash="dash", annotation_text="offline RF test accuracy (0.811)")
        f.update_layout(height=360, xaxis_title="time observed (ms)", yaxis_title="accuracy",
                        yaxis_range=[0, 1], margin=dict(t=10), legend=dict(orientation="h", y=-0.2))
        st.plotly_chart(f, width="stretch")
    with c2:
        st.subheader("Live ML benchmark & DBA impact")
        comp_df = ml_sum_df.copy()
        comp_df["Gaming SLA Met (%)"] = [
            res[f"ML-QoS ({m})"].per_class.set_index("class").at["gaming", "sla_ok_pct"]
            for m in comp_df["Model"]
        ]
        comp_df["Overall SLA Met (%)"] = [
            res[f"ML-QoS ({m})"].summary["sla_ok_pct"] for m in comp_df["Model"]
        ]
        st.dataframe(
            comp_df.style.format({
                "Online Accuracy": "{:.1%}",
                "Online Weighted F1": "{:.3f}",
                "Offline Test Accuracy": "{:.1%}",
                "Offline Weighted F1": "{:.3f}",
                "Live Inference (ms/sample)": "{:.4f}",
                "Model Size (KB)": "{:.1f}",
                "Gaming SLA Met (%)": "{:.1f}%",
                "Overall SLA Met (%)": "{:.1f}%",
            }),
            width="stretch", hide_index=True,
        )
        st.caption(
            "All 3 classifiers from the notebooks are trained on the 70% split and tested live on "
            "unseen 30% flows. Random Forest delivers the fastest inference latency for 1 ms DBA cycles."
        )

    with st.expander("Per-class Precision, Recall & F1-Score on live OLT traffic (RF, KNN, SVM)"):
        st.dataframe(
            ml_per_cls_df.style.format({"Precision": "{:.3f}", "Recall": "{:.3f}", "F1-Score": "{:.3f}"}),
            width="stretch", hide_index=True,
        )

    st.markdown(
        "The OLT runs the paper's **Random Forest** (120 trees, depth 6), **KNN** (`k=7`, StandardScaler), "
        "and **SVM** (RBF kernel, `C=0.3`, StandardScaler) — all trained on the 70% split. "
        "They do not receive the dataset's clean feature values: the OLT measures packet size, packet "
        "rate and bit rate from the bursty traffic it actually receives. So accuracy starts "
        "lower and climbs as the window grows. Flows are re-classified every "
        f"{cfg.warmup_ms:.0f} ms; until the first decision they ride the best-effort (`web`) queue.")

    rf_model, _ = load_and_train()
    c1, c2 = st.columns([1, 2])
    with c1:
        st.subheader("Random Forest feature importance")
        fi = pd.Series(rf_model.feature_importances_, index=FEATURES).sort_values()
        ffig = go.Figure(go.Bar(x=fi.values, y=fi.index, orientation="h",
                                marker_color="#4C78A8",
                                text=[f"{v:.3f}" for v in fi.values], textposition="auto"))
        ffig.update_layout(height=260, margin=dict(l=0, r=10, t=10, b=0),
                           xaxis_title="Gini importance", xaxis_range=[0, max(fi.values) * 1.2])
        st.plotly_chart(ffig, width="stretch")
    with c2:
        st.subheader("How ML is happening inside the OLT")
        st.markdown(f"""
1. **Offline training (zero leakage):** `load_and_train_all()` fits **Random Forest**, **KNN**, and **SVM** on the **70% stratified training split** (`35,000` flows). All simulated flows are drawn strictly from the **30% unseen test split** (`15,000` flows).
2. **Live feature measurement:** At each checkpoint (`{cfg.warmup_ms:.0f} ms`, `{2*cfg.warmup_ms:.0f} ms`, …), `measure_features()` estimates each flow's `packet_size_bytes` (with 15% per-packet spread), `packets_per_sec`, and `traffic_rate_mbps` from the bursty arrivals observed so far.
3. **Growing-window inference:** Each classifier runs `model.predict()` on those noisy measured features. Before the first checkpoint (`t < {cfg.warmup_ms:.0f} ms`), flows default to the best-effort (`web`) T-CONT.
4. **DBA actuation:** Every `1 ms` cycle, **ML-QoS (Random Forest)**, **ML-QoS (KNN)**, and **ML-QoS (SVM)** each use their respective predicted classes to grant bandwidth with strict priority (`gaming > video > web > iot`) after small per-class minimums.
""")

    ml_scheme_sel = st.selectbox("Inspect per-flow classification impact for scheme", list(ML_SCHEME_MAP.keys()), index=0)
    ml = res[ml_scheme_sel].per_flow
    wrong = ml[ml["class"] != ml["pred"]]
    right = ml[ml["class"] == ml["pred"]]
    m = st.columns(3)
    m[0].metric("Misclassified flows", f"{len(wrong)} / {len(ml)}")
    m[1].metric("SLA met — correctly classified", f"{right['sla_ok'].mean():.0%}" if len(right) else "–")
    m[2].metric("SLA met — misclassified", f"{wrong['sla_ok'].mean():.0%}" if len(wrong) else "–")

    with st.expander("Live OLT measured features vs. true dataset features (all 3 models)"):
        comp = pd.DataFrame({
            "flow": scn.flows["flow"],
            "onu": scn.flows["onu"],
            "true_class": scn.flows["traffic_type"],
            "pred_RF": scn.flows["pred_type_Random Forest"],
            "pred_KNN": scn.flows["pred_type_KNN"],
            "pred_SVM": scn.flows["pred_type_SVM"],
            "true_pkt_bytes": scn.flows["packet_size_bytes"].round(1),
            "meas_pkt_bytes": scn.measured["packet_size_bytes"].round(1),
            "true_pps": scn.flows["packets_per_sec"].round(1),
            "meas_pps": scn.measured["packets_per_sec"].round(1),
            "true_mbps": scn.flows["traffic_rate_mbps"].round(3),
            "meas_mbps": scn.measured["traffic_rate_mbps"].round(3),
        })
        st.dataframe(comp.head(30), width="stretch", hide_index=True)

    with st.expander(f"Misclassified flows under {ml_scheme_sel}"):
        st.dataframe(wrong[["flow", "onu", "class", "pred", "rate_mbps", "p95_delay_ms", "loss", "sla_ok"]]
                     .round(3), width="stretch", hide_index=True)

# ----------------------------------------------------------------------------
# Tab 5: load sweep
# ----------------------------------------------------------------------------
with tabs[4]:
    st.markdown("Repeats the simulation at several loads (same topology and seed; "
                "simulated time capped at 3 s to keep it quick).")
    loads = st.multiselect("Loads", [0.7, 0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2],
                           default=[0.8, 0.9, 0.95, 1.0, 1.05, 1.1])
    if st.button("Run load sweep", type="primary") and loads:
        with st.spinner("Running sweep…"):
            st.session_state["sweep"] = sweep({**cfg.to_dict(), "duration_s": min(cfg.duration_s, 3.0)},
                                              tuple(sorted(loads)))
    if "sweep" in st.session_state:
        df = st.session_state["sweep"]
        metric = st.selectbox("Metric", ["SLA gaming %", "sla_ok_pct", "SLA video %", "SLA web %",
                                         "SLA iot %", "gaming_p95_ms", "mean_delay_ms", "loss_pct",
                                         "utilization_pct"])
        f = go.Figure([go.Scatter(x=df[df.scheme == s]["load"], y=df[df.scheme == s][metric],
                                  mode="lines+markers", name=s, line=dict(color=SCHEME_COLORS[s]))
                       for s in SCHEMES])
        f.update_layout(height=420, xaxis_title="offered load", yaxis_title=metric,
                        yaxis_type="log" if metric.endswith("_ms") else "linear")
        st.plotly_chart(f, width="stretch")
        st.dataframe(df.round(2), width="stretch", hide_index=True)

# ----------------------------------------------------------------------------
# Tab 6: about
# ----------------------------------------------------------------------------
with tabs[5]:
    st.markdown(f"""
### How the Simulation Works (End-to-End Pipeline)

1. **Optical layer (`pon_sim/optical.py`):**
   - Each ONU is assigned a random fibre length ({cfg.fiber_min_km:g} to {cfg.fiber_max_km:g} km).
   - Received power at the OLT is computed from the link budget: `{cfg.tx_power_dbm} dBm` launch − `{cfg.fiber_loss_db_per_km} dB/km` fibre loss − `{10*np.log10(cfg.n_onus)+cfg.splitter_excess_db:.1f} dB` splitter loss − `{cfg.connector_loss_db} dB` connector loss (− injected fault attenuation).
   - Optical margin determines Q-factor → Bit Error Rate (BER) → per-packet error rate (PER, without FEC). ONUs with margin `< −4 dB` enter **LOS** and cannot transmit.

2. **Traffic & burstiness model (`pon_sim/traffic.py`):**
   - Flows are sampled from the dataset's **30% test split** until total offered load reaches `{cfg.target_load:.2f} × {cfg.usable_mbps:.0f} Mbps`.
   - Each flow's arrivals are modulated by a **two-state Markov ON/OFF process** per class (steady gaming, adaptive video segments, heavy-burst web page loads, periodic IoT) and drawn via Poisson packet counts per `{cfg.cycle_ms:g} ms` cycle.

3. **Machine learning inside the OLT (`pon_sim/classifier.py` & `pon_sim/simulator.py`):**
   - A **Random Forest** (120 trees, `max_depth=6`, `min_samples_split=20`, `min_samples_leaf=10`) is trained on the **70% stratified training split** (`35,000` flows) using `packet_size_bytes`, `packets_per_sec`, and `traffic_rate_mbps`.
   - The OLT **never** sees ground-truth labels. Instead, it measures packet size, packet rate, and bit rate from the bursty upstream traffic it actually receives, classifying each flow at `{cfg.warmup_ms:.0f} ms` and re-classifying every `{cfg.warmup_ms:.0f} ms` as the observation window grows.
   - Until the first classification completes, flows are treated as best-effort (`web`).

4. **1 ms DBA cycle loop (`pon_sim/dba.py` & `pon_sim/simulator.py`):**
   In every `{cfg.cycle_ms:g} ms` cycle ({cfg.n_cycles:,} cycles total), the simulator executes 4 steps:
   1. **Report:** Each non-LOS ONU reports its per-flow (per-T-CONT) buffer backlog to the OLT.
   2. **Grant (DBA):** The OLT allocates up to `{cfg.usable_mbps:.0f} Mbps` (`{cfg.overhead_frac:.0%}` overhead deducted from `1.244 Gbps` GPON upstream) using one of four schemes:
      - **Static TDMA:** Equal fixed timeslot per ONU; unused slots are wasted.
      - **IPACT (class-blind):** Limited service with excess redistribution; full utilisation, no QoS priority.
      - **ML-QoS DBA:** Small guaranteed minimum share per class, then strict priority `gaming > video > web > iot` using the **ML-predicted** class.
      - **Oracle-QoS DBA:** Identical policy using the **true** class (theoretical upper bound for a 100% accurate classifier).
   3. **Transmit & optical errors:** Granted bytes leave ONU queues; packets corrupted by optical BER are counted as lost.
   4. **Arrivals & overflow:** New cycle arrivals enter each ONU's `{cfg.onu_buffer_kb} KB` FIFO buffer; bytes exceeding buffer capacity are dropped.

5. **Metrics & SLA evaluation:**
   - Per-byte queueing + propagation delay is computed from cumulative arrival and departure curves of each flow.
   - SLA targets: p95 delay ≤ {", ".join(f"{c} {v:g} ms" for c, v in cfg.sla_p95_ms.items())} and total loss ≤ {cfg.sla_max_loss:.0%}.

### Reading the Results
* Below saturation, any work-conserving DBA (IPACT, ML-QoS, Oracle) meets almost every SLA; Static TDMA fails because bursty ONUs cannot borrow idle slots.
* Near and above full load, class-aware schemes protect latency-critical gaming and video traffic. The gap between **ML-QoS** and **Oracle-QoS** is the cost of online classification errors.

### Assumptions and Limits
Fluid, cycle-level model (not packet-by-packet); one OLT, one splitter; upstream only; no FEC; no TCP feedback. The traffic is synthetic, as is the dataset. This is a teaching and demo model, not a validated GPON implementation.
""")

# ----------------------------------------------------------------------------
# Tab 7: Study figures (all offline notebook & dataset figures)
# ----------------------------------------------------------------------------
with tabs[6]:
    RUN_DIR = Path(__file__).resolve().parents[1] / "run"
    FIG_DIR = RUN_DIR / "figures"
    RES_DIR = RUN_DIR / "results"

    st.subheader("Offline ML Study & Dataset Figures")
    st.caption("Pre-generated figures and evaluation tables from the paper's dataset & ML benchmark (`run/figures/` and `run/results/`).")

    def show_fig_grid(items):
        for i in range(0, len(items), 2):
            cols = st.columns(2)
            for col, (fname, title, cap) in zip(cols, items[i:i + 2]):
                p = FIG_DIR / fname
                with col:
                    if p.exists():
                        st.markdown(f"**{title}**")
                        st.image(str(p), caption=cap, width="stretch")
                    else:
                        st.info(f"Missing figure: `{fname}`")

    with st.expander("1. Dataset & Feature Space", expanded=True):
        show_fig_grid([
            ("traffic_class_distribution.png", "Traffic class distribution", "Class counts across the 50,000 synthetic PON flows."),
            ("feature_distributions_by_class.png", "Feature distributions by class", "Distribution of packet size, packet rate, and traffic rate per class."),
            ("scatter_packet_size_vs_rate.png", "Packet size vs. traffic rate", "Class overlap in packet size vs. bit rate space."),
            ("scatter_packets_vs_rate.png", "Packets/sec vs. traffic rate", "Class separation in packet rate vs. bit rate space."),
            ("pairplot_features.png", "Feature pairplot", "Pairwise feature relationships across all four traffic classes."),
        ])

    with st.expander("2. Model Performance, Cross-Validation & Overfitting", expanded=True):
        show_fig_grid([
            ("confusion_matrices.png", "Offline confusion matrices", "Hold-out test confusion matrices for KNN, Random Forest, and SVM."),
            ("cv_f1_boxplot.png", "Cross-validation F1-score", "K-fold cross-validation F1 comparison across models."),
            ("train_test_f1_comparison.png", "Train vs. test F1-score", "Comparison of training and test F1 scores."),
            ("overfitting_gap.png", "Overfitting gap", "Train-test generalization gap for KNN, Random Forest, and SVM."),
        ])

    with st.expander("3. Learning Curves", expanded=False):
        show_fig_grid([
            ("learning_curve_Random_Forest.png", "Learning curve — Random Forest", "Training vs. validation score as sample size increases."),
            ("learning_curve_KNN.png", "Learning curve — KNN", "Training vs. validation score for K-Nearest Neighbors."),
            ("learning_curve_SVM.png", "Learning curve — SVM", "Training vs. validation score for Support Vector Machine."),
        ])

    with st.expander("4. Computational Cost & Model Size", expanded=False):
        show_fig_grid([
            ("training_time_models.png", "Training time comparison", "Model fit time across KNN, Random Forest, and SVM."),
            ("inference_time_models.png", "Inference latency comparison", "Per-sample prediction time (Random Forest is fastest for real-time OLT use)."),
            ("model_size_models.png", "Model size comparison", "Serialized model footprint in KB."),
        ])

    with st.expander("5. Benchmark Result Tables (CSV)", expanded=False):
        for csv_path, label in [
            (RES_DIR / "cv_summary.csv", "Cross-validation summary"),
            (RES_DIR / "latency_and_size.csv", "Latency & model size"),
            (RUN_DIR / "overfitting_analysis_results.csv", "Overfitting analysis"),
            (RES_DIR / "table_class_profiles.csv", "Traffic class profiles"),
        ]:
            if csv_path.exists():
                st.markdown(f"**{label}** (`{csv_path.name}`)")
                st.dataframe(pd.read_csv(csv_path), width="stretch", hide_index=True)
