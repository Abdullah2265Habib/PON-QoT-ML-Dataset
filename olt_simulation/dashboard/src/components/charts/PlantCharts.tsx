import { useMemo, useState } from "react"
import { scaleBand, scaleLinear } from "d3-scale"
import { area, curveMonotoneX, stack } from "d3-shape"
import { AxisX, GridY, M, Tip, TipRow, barPath, useWidth } from "./core"
import { CLASSES, CLASS_LABEL, CLASS_VAR, STATUS_VAR, fmt, type PlantRow } from "@/lib/data"

export function ThroughputArea({
  data,
  stepMs,
  usable,
  playheadMs,
  height = 230,
}: {
  data: number[][]
  stepMs: number
  usable: number
  playheadMs: number
  height?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hi, setHi] = useState<number | null>(null)
  const rows = useMemo(() => data.map((r, i) => ({ t: i * stepMs, gaming: r[0], video: r[1], web: r[2], iot: r[3] })), [data, stepMs])
  const stacked = useMemo(() => stack<(typeof rows)[number]>().keys([...CLASSES])(rows), [rows])
  const tMax = rows[rows.length - 1]?.t ?? 1
  const x = scaleLinear().domain([0, tMax]).range([M.l, width - M.r])
  const yMax = Math.max(usable * 1.1, ...stacked[3].map((d) => d[1]))
  const y = scaleLinear().domain([0, yMax]).range([height - M.b, M.t]).nice()
  const gen = area<[number, number]>()
    .x((_, i) => x(rows[i].t))
    .y0((d) => y(d[0]))
    .y1((d) => Math.min(y(d[0]), y(d[1]) + 1))
    .curve(curveMonotoneX)

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = x.invert(e.clientX - r.left + M.l)
    setHi(Math.max(0, Math.min(rows.length - 1, Math.round(t / stepMs))))
  }

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label="Upstream throughput over time, stacked by true service class" className="block">
        <GridY ticks={y.ticks(4)} y={y} x0={M.l} x1={width - M.r} fmt={(v) => v.toLocaleString()} />
        <AxisX ticks={x.ticks(Math.floor(width / 110))} x={x} y0={height - M.b} fmt={(v) => v.toLocaleString()} title="time (ms)" width={width} />
        {stacked.map((s) => (
          <path key={s.key} d={gen(s as unknown as [number, number][]) ?? ""} fill={CLASS_VAR[s.key as keyof typeof CLASS_VAR]} fillOpacity={0.9} />
        ))}
        <line x1={M.l} x2={width - M.r} y1={y(usable)} y2={y(usable)} stroke="hsl(var(--foreground))" strokeOpacity={0.6} strokeDasharray="4 4" />
        <text x={M.l + 6} y={y(usable) - 6} fontSize={11} fill="hsl(var(--foreground))">
          Usable capacity {usable.toFixed(0)} Mbps
        </text>
        <line x1={x(playheadMs)} x2={x(playheadMs)} y1={M.t} y2={height - M.b} stroke="hsl(var(--primary))" strokeWidth={2} />
        {hi != null && <line x1={x(rows[hi].t)} x2={x(rows[hi].t)} y1={M.t} y2={height - M.b} stroke="var(--axis)" />}
        <rect x={M.l} y={M.t} width={Math.max(0, width - M.l - M.r)} height={height - M.t - M.b} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHi(null)} />
      </svg>
      {hi != null && (
        <Tip x={x(rows[hi].t)} y={M.t} width={width}>
          <div className="mb-1 font-medium">
            t = <span className="num">{rows[hi].t.toLocaleString()} ms</span>
          </div>
          {[...CLASSES].reverse().map((c) => (
            <TipRow key={c} color={CLASS_VAR[c]} label={CLASS_LABEL[c]} value={`${rows[hi][c].toFixed(0)} Mbps`} />
          ))}
          <div className="mt-1 border-t pt-1">
            <TipRow label="Total" value={`${CLASSES.reduce((a, c) => a + rows[hi][c], 0).toFixed(0)} Mbps`} />
          </div>
        </Tip>
      )}
    </div>
  )
}

export function MarginColumns({
  plant,
  selected,
  onSelect,
  height = 200,
}: {
  plant: PlantRow[]
  selected: number | null
  onSelect: (o: number | null) => void
  height?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hi, setHi] = useState<number | null>(null)
  const x = scaleBand<number>().domain(plant.map((p) => p.onu)).range([M.l, width - M.r]).padding(0.25)
  const lo = Math.min(-6, ...plant.map((p) => p.margin_db))
  const hiV = Math.max(12, ...plant.map((p) => p.margin_db))
  const y = scaleLinear().domain([lo, hiV]).range([height - M.b, M.t]).nice()
  const bw = Math.min(24, x.bandwidth())
  const y0 = y(0)
  const r = hi != null ? plant.find((p) => p.onu === hi) : null

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label="Optical margin over OLT sensitivity per ONU" className="block">
        <GridY ticks={y.ticks(5)} y={y} x0={M.l} x1={width - M.r} fmt={(v) => (v > 0 ? `+${v}` : String(v))} />
        <line x1={M.l} x2={width - M.r} y1={y0} y2={y0} stroke="hsl(var(--foreground))" strokeOpacity={0.7} />
        <text x={M.l + 4} y={M.t + 2} dy="0.7em" fontSize={11} fill="hsl(var(--foreground))">
          0 dB = OLT sensitivity
        </text>
        <line x1={M.l} x2={width - M.r} y1={y(-4)} y2={y(-4)} stroke="var(--st-los)" strokeDasharray="4 4" />
        <text x={width - M.r} y={y(-4) + 13} textAnchor="end" fontSize={11} fill="var(--ink-2)">
          LOS below −4 dB
        </text>
        {plant.map((p) => {
          const bx = (x(p.onu) ?? 0) + (x.bandwidth() - bw) / 2
          const sel = selected === p.onu
          return (
            <path
              key={p.onu}
              d={barPath(bx, y0, bw, y(p.margin_db))}
              fill={STATUS_VAR[p.status]}
              opacity={selected != null && !sel ? 0.45 : 1}
              stroke={sel ? "hsl(var(--foreground))" : "none"}
              strokeWidth={1.5}
            />
          )
        })}
        {plant.map((p, i) =>
          i % (width < 600 ? 4 : 2) === 0 ? (
            <text key={p.onu} x={(x(p.onu) ?? 0) + x.bandwidth() / 2} y={height - M.b + 16} textAnchor="middle" className="num" fontSize={10.5} fill="var(--ink-2)">
              {p.onu}
            </text>
          ) : null,
        )}
        <text x={width - M.r} y={height - 4} textAnchor="end" fontSize={11} fill="var(--ink-2)">
          ONU
        </text>
        {plant.map((p) => (
          <rect
            key={p.onu}
            x={x(p.onu)}
            y={M.t}
            width={x.step()}
            height={height - M.t - M.b}
            fill="transparent"
            className="cursor-pointer"
            onPointerEnter={() => setHi(p.onu)}
            onPointerLeave={() => setHi(null)}
            onClick={() => onSelect(selected === p.onu ? null : p.onu)}
          />
        ))}
      </svg>
      {r && (
        <Tip x={(x(r.onu) ?? 0) + x.bandwidth() / 2} y={M.t} width={width}>
          <div className="mb-1 font-medium">ONU {r.onu}</div>
          <TipRow color={STATUS_VAR[r.status]} label="Status" value={r.status} />
          <TipRow label="Margin" value={`${fmt.db(r.margin_db)} dB`} />
          <TipRow label="Rx power" value={`${r.rx_power_dbm.toFixed(2)} dBm`} />
          <TipRow label="Fibre" value={`${r.fiber_km} km`} />
        </Tip>
      )}
    </div>
  )
}
