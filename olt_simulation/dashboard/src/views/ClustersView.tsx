import { useState } from "react"
import { Panel, Segmented } from "@/components/shell"
import { ClusterScatter, CLASS_MARKER, type AxisSpec } from "@/components/charts/ClusterScatter"
import { LineChart } from "@/components/charts/LineChart"
import { Marker } from "@/components/charts/core"
import { CLASSES, CLASS_LABEL, CLASS_VAR, type ClassName } from "@/lib/data"
import { cn } from "@/lib/utils"

export interface ClusterData {
  features: string[]
  classes: ClassName[]
  perClass: number
  total: number
  points: number[][] // [class index, packet size, packets/s, Mbps]
  density: Record<string, { x: number[] } & Record<ClassName, number[]>>
  stats: Record<ClassName, Record<string, { mean: number; std: number }> & { count: number }>
  figures: { file: string; caption: string }[]
}

const AXES: Record<string, AxisSpec> = {
  packet_size_bytes: { key: 1, label: "Packet size", unit: "bytes", fmt: (v) => v.toLocaleString() },
  packets_per_sec: { key: 2, label: "Packet rate", unit: "packets/s", fmt: (v) => v.toLocaleString() },
  traffic_rate_mbps: { key: 3, label: "Traffic rate", unit: "Mbps", fmt: (v) => String(v) },
}
const PAIRS = ["size-rate", "pps-rate", "size-pps"] as const
type Pair = (typeof PAIRS)[number]
const PAIR_AXES: Record<Pair, [string, string]> = {
  "size-rate": ["packet_size_bytes", "traffic_rate_mbps"],
  "pps-rate": ["packets_per_sec", "traffic_rate_mbps"],
  "size-pps": ["packet_size_bytes", "packets_per_sec"],
}
const PAIR_LABEL: Record<Pair, string> = {
  "size-rate": "Size × rate",
  "pps-rate": "Packets/s × rate",
  "size-pps": "Size × packets/s",
}

function ClassToggles({ visible, onChange }: { visible: Record<ClassName, boolean>; onChange: (v: Record<ClassName, boolean>) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">Traffic classes shown</legend>
      {CLASSES.map((c) => {
        const id = `cls-${c}`
        return (
          <label
            key={c}
            htmlFor={id}
            className={cn(
              "flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-md border px-2.5 text-[13px] transition-colors duration-150",
              visible[c] ? "bg-card text-foreground" : "bg-muted text-muted-foreground line-through",
              "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
            )}
          >
            <input id={id} type="checkbox" className="sr-only" checked={visible[c]} onChange={(e) => onChange({ ...visible, [c]: e.target.checked })} />
            <svg width={12} height={12} aria-hidden>
              <Marker shape={CLASS_MARKER[c]} x={6} y={6} size={9} fill={visible[c] ? CLASS_VAR[c] : "var(--axis)"} ring="transparent" />
            </svg>
            {CLASS_LABEL[c]}
          </label>
        )
      })}
    </fieldset>
  )
}

export function ClustersView({ data, error }: { data: ClusterData | null; error: string | null }) {
  const [pair, setPair] = useState<Pair>("size-rate")
  const [visible, setVisible] = useState<Record<ClassName, boolean>>({ gaming: true, video: true, web: true, iot: true })

  if (error)
    return (
      <div role="alert" className="panel px-5 py-6 text-[14px]">
        <div className="font-semibold">The cluster data did not load.</div>
        <p className="mt-1 text-muted-foreground">
          {error}. Run <code className="num">python export_cluster_data.py</code> in <code className="num">olt_simulation/</code>.
        </p>
      </div>
    )
  if (!data) return <div className="panel h-[520px] animate-pulse" aria-busy="true" aria-label="Loading cluster data" />

  const [fx, fy] = PAIR_AXES[pair]

  return (
    <div className="grid gap-4">
      <Panel
        title="Traffic classes in feature space"
        sub={`${data.perClass.toLocaleString()} random flows per class from the ${data.total.toLocaleString()}-flow dataset. Large marks are class centroids.`}
        actions={<Segmented name="pair" label="Feature pair" value={pair} options={PAIRS} onChange={setPair} render={(p) => PAIR_LABEL[p]} />}
      >
        <div className="px-4 pt-3">
          <ClassToggles visible={visible} onChange={setVisible} />
        </div>
        <div className="px-3 pb-3 pt-2">
          <ClusterScatter points={data.points} xAxis={AXES[fx]} yAxis={AXES[fy]} visible={visible} />
        </div>
        <p className="border-t px-4 py-2.5 text-[12px] text-muted-foreground">
          IoT forms its own tight cluster at small packets and low rates. Gaming and web overlap across all three features, which is where every classifier
          loses accuracy. Hide classes above to see each cluster on its own.
        </p>
      </Panel>

      <Panel title="Feature distributions by class" sub="Kernel density estimate over the full dataset">
        <div className="grid gap-0 xl:grid-cols-3">
          {data.features.map((f, i) => {
            const d = data.density[f]
            const ax = AXES[f]
            return (
              <div key={f} className={cn("min-w-0 px-3 pb-3 pt-3", i > 0 && "border-t xl:border-l xl:border-t-0")}>
                <h3 className="px-1 text-[13px] font-semibold">
                  {ax.label} <span className="font-normal text-muted-foreground">({ax.unit})</span>
                </h3>
                <LineChart
                  ariaLabel={`Density of ${ax.label} for each traffic class`}
                  series={CLASSES.filter((c) => visible[c]).map((c) => ({
                    key: c,
                    label: CLASS_LABEL[c],
                    color: CLASS_VAR[c],
                    points: d.x.map((xv, k) => [xv, d[c][k]] as [number, number]),
                    band: d.x.map((_, k) => [0, d[c][k]] as [number, number]),
                  }))}
                  xDomain={[d.x[0], d.x[d.x.length - 1]]}
                  xFmt={ax.fmt}
                  yFmt={(v) => (v === 0 ? "0" : v.toPrecision(2))}
                  tipTitle={(v) => `${ax.label} ${ax.fmt(Math.round(v * 100) / 100)} ${ax.unit}`}
                  height={220}
                />
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2.5">
          {CLASSES.map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 text-[12px]">
              <span className="inline-block h-0.5 w-4 rounded" style={{ background: CLASS_VAR[c] }} />
              {CLASS_LABEL[c]}
            </span>
          ))}
          <span className="text-[12px] text-muted-foreground">· the class toggles above also filter these curves</span>
        </div>
      </Panel>

      <Panel title="Class profiles" sub="Mean ± standard deviation over the full dataset">
        <div className="overflow-x-auto px-1 pb-2 pt-2">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Class</th>
                <th className="px-3 py-2 text-right font-medium">Flows</th>
                {data.features.map((f) => (
                  <th key={f} className="px-3 py-2 text-right font-medium">
                    {AXES[f].label} ({AXES[f].unit})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CLASSES.map((c) => (
                <tr key={c} className="border-t">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <svg width={12} height={12} aria-hidden className="mr-2 inline-block align-[-1px]">
                      <Marker shape={CLASS_MARKER[c]} x={6} y={6} size={9} fill={CLASS_VAR[c]} ring="transparent" />
                    </svg>
                    {CLASS_LABEL[c]}
                  </td>
                  <td className="num px-3 py-2.5 text-right">{data.stats[c].count.toLocaleString()}</td>
                  {data.features.map((f) => {
                    const st = data.stats[c][f]
                    const d = f === "traffic_rate_mbps" ? 2 : 0
                    return (
                      <td key={f} className="num px-3 py-2.5 text-right">
                        {st.mean.toFixed(d)} <span className="text-muted-foreground">± {st.std.toFixed(d)}</span>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Figures from the notebooks" sub="As exported to run/figures by the case-study notebook. Their class colours differ from this dashboard's.">
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          {data.figures.map((f) => (
            <figure key={f.file} className={cn("min-w-0", f.file.includes("distributions") && "lg:col-span-2", f.file.includes("pairplot") && "w-full max-w-[860px] lg:col-span-2")}>
              <div className="overflow-hidden rounded-md border bg-white">
                <img src={f.file} alt={f.caption} loading="lazy" className="block h-auto w-full" />
              </div>
              <figcaption className="mt-1.5 text-[12px] text-muted-foreground">{f.caption}</figcaption>
            </figure>
          ))}
        </div>
      </Panel>
    </div>
  )
}
