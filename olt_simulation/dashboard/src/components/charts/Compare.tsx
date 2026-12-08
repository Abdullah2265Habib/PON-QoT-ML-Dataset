import { useState } from "react"
import { scaleBand, scaleLinear, scaleLog } from "d3-scale"
import { AxisX, GridY, M, Marker, Tip, TipRow, barPath, logTicks, useWidth } from "./core"
import { CLASSES, CLASS_LABEL, SCHEMES, SCHEME_STYLE, fmt, type ClassName, type SchemeName } from "@/lib/data"

type Val = Record<SchemeName, Record<ClassName, number | null>>

/** Columns grouped by class, one per scheme. Values are percentages. */
export function GroupedColumns({ values, height = 260 }: { values: Val; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hi, setHi] = useState<ClassName | null>(null)
  const x0 = scaleBand<ClassName>().domain([...CLASSES]).range([M.l, width - M.r]).paddingInner(0.28).paddingOuter(0.1)
  const x1 = scaleBand<SchemeName>().domain([...SCHEMES]).range([0, x0.bandwidth()]).padding(0.08)
  const y = scaleLinear().domain([0, 100]).range([height - M.b, M.t])
  const bw = Math.min(24, x1.bandwidth())
  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label="Percent of flows meeting their SLA, by class and scheme" className="block">
        <GridY ticks={[0, 25, 50, 75, 100]} y={y} x0={M.l} x1={width - M.r} fmt={(v) => `${v}%`} />
        <line x1={M.l} x2={width - M.r} y1={y(0)} y2={y(0)} stroke="var(--axis)" />
        {CLASSES.map((c) => (
          <g key={c} transform={`translate(${x0(c)},0)`}>
            {hi === c && <rect x={-6} y={M.t} width={x0.bandwidth() + 12} height={height - M.t - M.b} fill="hsl(var(--muted))" rx={4} />}
            {SCHEMES.map((s) => {
              const v = values[s][c] ?? 0
              const bx = (x1(s) ?? 0) + (x1.bandwidth() - bw) / 2
              return <path key={s} d={barPath(bx, y(0), bw, y(v))} fill={SCHEME_STYLE[s].color} />
            })}
            {SCHEMES.map((s) => {
              const v = values[s][c]
              if (v == null || s !== "ML-QoS DBA") return null
              const cx = (x1(s) ?? 0) + x1.bandwidth() / 2
              return (
                <text key={s} x={cx} y={y(v) - 6} textAnchor="middle" className="num" fontSize={11} fontWeight={600} fill="hsl(var(--foreground))">
                  {v.toFixed(0)}
                </text>
              )
            })}
            <text x={x0.bandwidth() / 2} y={height - M.b + 18} textAnchor="middle" fontSize={12} fill="hsl(var(--foreground))">
              {CLASS_LABEL[c]}
            </text>
            <rect x={-6} y={M.t} width={x0.bandwidth() + 12} height={height - M.t - M.b} fill="transparent" onPointerEnter={() => setHi(c)} onPointerLeave={() => setHi(null)} />
          </g>
        ))}
      </svg>
      {hi && (
        <Tip x={(x0(hi) ?? 0) + x0.bandwidth()} y={M.t} width={width}>
          <div className="mb-1 font-medium">{CLASS_LABEL[hi]} flows meeting SLA</div>
          {SCHEMES.map((s) => (
            <TipRow key={s} color={SCHEME_STYLE[s].color} marker={SCHEME_STYLE[s].marker} label={SCHEME_STYLE[s].short} value={fmt.pct(values[s][hi])} />
          ))}
        </Tip>
      )}
    </div>
  )
}

/** One row per class; schemes as marker dots on a log delay axis; SLA target as a tick. */
export function DelayDots({ values, targets, height = 260 }: { values: Val; targets: Record<ClassName, number>; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hi, setHi] = useState<ClassName | null>(null)
  const L = 72
  const all = SCHEMES.flatMap((s) => CLASSES.map((c) => values[s][c] ?? 0)).filter((v) => v > 0)
  const lo = Math.min(0.1, ...all, ...Object.values(targets)) * 0.8
  const hiV = Math.max(...all, ...Object.values(targets)) * 1.3
  const domLo = 10 ** Math.floor(Math.log10(lo))
  const domHi = 10 ** Math.ceil(Math.log10(hiV))
  const x = scaleLog().domain([domLo, domHi]).range([L, width - M.r]).clamp(true)
  const y = scaleBand<ClassName>().domain([...CLASSES]).range([M.t, height - M.b]).padding(0.2)
  const ticks = logTicks(domLo, domHi)

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label="95th percentile upstream delay per class and scheme against SLA targets" className="block">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={M.t} y2={height - M.b} stroke="var(--grid)" />
          </g>
        ))}
        <AxisX ticks={ticks} x={x} y0={height - M.b} fmt={(v) => (v < 1 ? String(v) : v.toLocaleString())} title="p95 delay (ms, log)" width={width} />
        {CLASSES.map((c) => {
          const cy = (y(c) ?? 0) + y.bandwidth() / 2
          const tgt = targets[c]
          return (
            <g key={c}>
              {hi === c && <rect x={0} y={y(c)} width={width} height={y.bandwidth()} fill="hsl(var(--muted))" rx={4} />}
              <text x={0} y={cy - 7} dy="0.33em" fontSize={12} fill="hsl(var(--foreground))">
                {CLASS_LABEL[c]}
              </text>
              <text x={0} y={cy + 9} dy="0.33em" className="num" fontSize={10.5} fill="var(--ink-2)">
                ≤ {tgt} ms
              </text>
              <rect x={L} y={cy - y.bandwidth() / 2 + 6} width={Math.max(0, x(tgt) - L)} height={y.bandwidth() - 12} fill="var(--st-ok)" opacity={0.1} />
              <line x1={L} x2={width - M.r} y1={cy} y2={cy} stroke="var(--grid)" />
              <line x1={x(tgt)} x2={x(tgt)} y1={cy - y.bandwidth() / 2 + 4} y2={cy + y.bandwidth() / 2 - 4} stroke="hsl(var(--foreground))" strokeWidth={2} />
              {SCHEMES.map((s, k) => {
                const v = values[s][c]
                if (v == null) return null
                return <Marker key={s} shape={SCHEME_STYLE[s].marker} x={x(Math.max(v, domLo))} y={cy + (k - 1.5) * 3} size={s === "ML-QoS DBA" ? 12 : 10} fill={SCHEME_STYLE[s].color} />
              })}
              <rect x={0} y={y(c)} width={width} height={y.bandwidth()} fill="transparent" onPointerEnter={() => setHi(c)} onPointerLeave={() => setHi(null)} />
            </g>
          )
        })}
      </svg>
      {hi && (
        <Tip x={width * 0.7} y={(y(hi) ?? 0) + y.bandwidth()} width={width}>
          <div className="mb-1 font-medium">
            {CLASS_LABEL[hi]} p95 delay <span className="font-normal text-muted-foreground">(SLA {targets[hi]} ms)</span>
          </div>
          {SCHEMES.map((s) => (
            <TipRow key={s} color={SCHEME_STYLE[s].color} marker={SCHEME_STYLE[s].marker} label={SCHEME_STYLE[s].short} value={`${fmt.ms(values[s][hi])} ms`} />
          ))}
        </Tip>
      )}
    </div>
  )
}
