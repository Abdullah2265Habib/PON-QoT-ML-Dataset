import { useState } from "react"
import { Panel, SchemeKey } from "@/components/shell"
import { LineChart } from "@/components/charts/LineChart"
import { SCHEMES, SCHEME_STYLE, type SweepRow } from "@/lib/data"

const METRICS = [
  { key: "sla_ok_pct", label: "All flows meeting SLA", unit: "%", log: false },
  { key: "sla_gaming", label: "Gaming SLA", unit: "%", log: false },
  { key: "sla_video", label: "Video SLA", unit: "%", log: false },
  { key: "gaming_p95_ms", label: "Gaming p95 delay", unit: "ms", log: true },
  { key: "mean_delay_ms", label: "Mean delay", unit: "ms", log: true },
  { key: "loss_pct", label: "Loss", unit: "%", log: false },
  { key: "utilization_pct", label: "Utilisation", unit: "%", log: false },
] as const
type MetricKey = (typeof METRICS)[number]["key"]

export function SweepView({ sweep, faults, faultLabel, load }: { sweep: SweepRow[]; faults: string; faultLabel: string; load: number }) {
  const [metric, setMetric] = useState<MetricKey>("sla_ok_pct")
  const m = METRICS.find((x) => x.key === metric)!
  const rows = sweep.filter((r) => String(r.faults) === faults)
  const loads = [...new Set(rows.map((r) => r.load))].sort((a, b) => a - b)
  const get = (sc: string, L: number) => rows.find((r) => r.scheme === sc && r.load === L)
  const series = SCHEMES.map((sc) => ({
    key: sc,
    label: SCHEME_STYLE[sc].short,
    color: SCHEME_STYLE[sc].color,
    dash: SCHEME_STYLE[sc].dash,
    marker: SCHEME_STYLE[sc].marker,
    emphasis: sc === "ML-QoS DBA",
    points: loads.map((L) => [L, Number(get(sc, L)?.[metric] ?? NaN)] as [number, number]),
  }))
  const vals = series.flatMap((s) => s.points.map((p) => p[1])).filter((v) => Number.isFinite(v) && v > 0)
  const yDomain: [number, number] = m.log
    ? [10 ** Math.floor(Math.log10(Math.min(...vals))), 10 ** Math.ceil(Math.log10(Math.max(...vals)))]
    : m.unit === "%" && metric !== "loss_pct"
      ? [0, 100]
      : [0, Math.max(...vals) * 1.1]

  return (
    <div className="grid gap-4">
      <Panel
        title="Load sweep"
        sub={`Same topology and seed, 3 s simulated per point, fibre faults: ${faultLabel.toLowerCase()}. The dashed line marks the load selected above.`}
      >
        <div className="px-4 pt-3">
          <label htmlFor="metric" className="label mr-2">
            Metric
          </label>
          <select id="metric" value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)} className="h-8 rounded-md border bg-card px-2 text-[13px]">
            {METRICS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label} ({x.unit})
              </option>
            ))}
          </select>
        </div>
        <div className="relative px-3 pb-3 pt-3">
          <LineChart
            ariaLabel={`${m.label} against offered load for each scheme`}
            series={series}
            showMarkers
            endLabels
            yLog={m.log}
            xDomain={[loads[0], loads[loads.length - 1]]}
            yDomain={yDomain}
            xFmt={(v) => `${v.toFixed(2)}×`}
            yFmt={(v) => (m.unit === "ms" ? `${v < 1 ? v.toFixed(2) : v.toFixed(v < 10 ? 1 : 0)}` : `${v.toFixed(m.key === "loss_pct" ? 2 : 0)}%`)}
            xTitle="offered load (× usable capacity)"
            refs={[{ axis: "x", value: load, label: "selected" }]}
            tipTitle={(v) => `Load ${v.toFixed(2)}×`}
            height={360}
          />
        </div>
      </Panel>
      <Panel title="Sweep data" sub={`${m.label} (${m.unit}) by scheme and offered load`}>
        <div className="overflow-x-auto px-1 pb-2 pt-2">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Scheme</th>
                {loads.map((L) => (
                  <th key={L} className="num px-3 py-2 text-right font-medium">
                    {L.toFixed(2)}×
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SCHEMES.map((sc) => (
                <tr key={sc} className="border-t">
                  <td className="px-3 py-2">
                    <SchemeKey scheme={sc} bold={sc === "ML-QoS DBA"} />
                  </td>
                  {loads.map((L) => {
                    const v = Number(get(sc, L)?.[metric])
                    return (
                      <td key={L} className="num px-3 py-2 text-right">
                        {Number.isFinite(v) ? v.toFixed(m.unit === "ms" || metric === "loss_pct" ? 2 : 1) : "–"}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
