import { useMemo, useState, type ReactNode } from "react"
import { scaleLinear, scaleLog } from "d3-scale"
import { area, line, curveMonotoneX, curveStepAfter } from "d3-shape"
import { AxisX, GridY, M, Marker, Tip, TipRow, logTicks, useWidth } from "./core"
import type { SchemeStyle } from "@/lib/data"

export interface Series {
  key: string
  label: string
  color: string
  dash?: string
  marker?: SchemeStyle["marker"]
  points: [number, number][]
  emphasis?: boolean
  /** Optional [low, high] per point, drawn as a 12% wash behind the line. */
  band?: [number, number][]
}

export interface RefLine {
  axis: "x" | "y"
  value: number
  label: string
}

export function LineChart({
  series,
  height = 300,
  xLog,
  yLog,
  xDomain,
  yDomain,
  xFmt = (v) => String(v),
  yFmt = (v) => String(v),
  xTitle,
  refs = [],
  step,
  showMarkers,
  endLabels,
  tipTitle,
  ariaLabel,
}: {
  series: Series[]
  height?: number
  xLog?: boolean
  yLog?: boolean
  xDomain?: [number, number]
  yDomain?: [number, number]
  xFmt?: (v: number) => string
  yFmt?: (v: number) => string
  xTitle?: string
  refs?: RefLine[]
  step?: boolean
  showMarkers?: boolean
  endLabels?: boolean
  tipTitle?: (x: number) => ReactNode
  ariaLabel: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hx, setHx] = useState<number | null>(null)
  const rightPad = endLabels ? 84 : M.r

  const all = series.flatMap((s) => [...s.points, ...(s.band ?? []).map((b, i) => [s.points[i][0], b[0]] as [number, number]), ...(s.band ?? []).map((b, i) => [s.points[i][0], b[1]] as [number, number])])
  const xd = xDomain ?? [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))]
  const yd = yDomain ?? [Math.min(0, ...all.map((p) => p[1])), Math.max(...all.map((p) => p[1])) * 1.05]

  const x = useMemo(
    () => (xLog ? scaleLog() : scaleLinear()).domain(xd).range([M.l, width - rightPad]).clamp(true),
    [xLog, xd[0], xd[1], width, rightPad],
  )
  const y = useMemo(
    () => (yLog ? scaleLog() : scaleLinear()).domain(yd).range([height - M.b, M.t]).clamp(true),
    [yLog, yd[0], yd[1], height],
  )
  const xt = xLog ? logTicks(xd[0], xd[1]) : x.ticks(Math.max(3, Math.floor(width / 110)))
  const yt = yLog ? logTicks(yd[0], yd[1]) : y.ticks(5)

  const gen = line<[number, number]>()
    .x((d) => x(d[0]))
    .y((d) => y(d[1]))
    .curve(step ? curveStepAfter : curveMonotoneX)
    .defined((d) => d[1] != null && Number.isFinite(d[1]) && (!yLog || d[1] > 0))

  // Hover: nearest x among all series' x values.
  const xs = useMemo(() => [...new Set(all.map((p) => p[0]))].sort((a, b) => a - b), [series])
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect()
    const v = x.invert(e.clientX - r.left + M.l)
    let best = xs[0]
    for (const c of xs) if (Math.abs(c - v) < Math.abs(best - v)) best = c
    setHx(best)
  }
  const nearest = (s: Series, xv: number) => {
    let b = s.points[0]
    for (const p of s.points) if (Math.abs(p[0] - xv) < Math.abs(b[0] - xv)) b = p
    return b
  }

  // End labels: sorted by final y, nudged apart, with leader lines.
  const ends = endLabels
    ? series
        .map((s) => ({ s, p: s.points[s.points.length - 1] }))
        .filter((e) => e.p && e.p[1] != null)
        .map((e) => ({ ...e, y0: y(e.p[1]), yl: y(e.p[1]) }))
        .sort((a, b) => a.y0 - b.y0)
    : []
  for (let i = 1; i < ends.length; i++) if (ends[i].yl - ends[i - 1].yl < 14) ends[i].yl = ends[i - 1].yl + 14

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block overflow-visible">
        <GridY ticks={yt} y={y} x0={M.l} x1={width - rightPad} fmt={yFmt} />
        <AxisX ticks={xt} x={x} y0={height - M.b} fmt={xFmt} title={xTitle} width={width - rightPad + M.r} />
        {refs.map((r) =>
          r.axis === "y" ? (
            <g key={r.label}>
              <line x1={M.l} x2={width - rightPad} y1={y(r.value)} y2={y(r.value)} stroke="hsl(var(--foreground))" strokeOpacity={0.55} strokeDasharray="4 4" />
              <text x={M.l + 6} y={y(r.value) - 6} fontSize={11} fill="var(--ink-2)">
                {r.label}
              </text>
            </g>
          ) : (
            <g key={r.label}>
              <line y1={M.t} y2={height - M.b} x1={x(r.value)} x2={x(r.value)} stroke="hsl(var(--foreground))" strokeOpacity={0.55} strokeDasharray="4 4" />
              <text x={x(r.value) + 5} y={M.t + 10} fontSize={11} fill="var(--ink-2)">
                {r.label}
              </text>
            </g>
          ),
        )}
        {series.map((s) =>
          s.band ? (
            <path
              key={`${s.key}-band`}
              d={
                area<number>()
                  .x((i) => x(s.points[i][0]))
                  .y0((i) => y(s.band![i][0]))
                  .y1((i) => y(s.band![i][1]))
                  .curve(step ? curveStepAfter : curveMonotoneX)(s.points.map((_, i) => i)) ?? ""
              }
              fill={s.color}
              fillOpacity={0.12}
            />
          ) : null,
        )}
        {[...series]
          .sort((a, b) => Number(!!a.emphasis) - Number(!!b.emphasis))
          .map((s) => (
            <g key={s.key}>
              <path
                d={gen(s.points) ?? ""}
                fill="none"
                stroke={s.color}
                strokeWidth={s.emphasis ? 2.5 : 2}
                strokeDasharray={s.dash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {showMarkers &&
                s.marker &&
                s.points.map((p) =>
                  p[1] == null || (yLog && p[1] <= 0) ? null : (
                    <Marker key={p[0]} shape={s.marker!} x={x(p[0])} y={y(p[1])} fill={s.color} size={8} />
                  ),
                )}
            </g>
          ))}
        {ends.map((e) => (
          <g key={e.s.key}>
            <line x1={x(e.p[0]) + 6} x2={width - rightPad + 10} y1={e.y0} y2={e.yl} stroke="var(--axis)" />
            <text x={width - rightPad + 13} y={e.yl} dy="0.32em" fontSize={11} fill="hsl(var(--foreground))">
              {e.s.label}
            </text>
          </g>
        ))}
        {hx != null && (
          <g pointerEvents="none">
            <line x1={x(hx)} x2={x(hx)} y1={M.t} y2={height - M.b} stroke="var(--axis)" />
            {series.map((s) => {
              const p = nearest(s, hx)
              if (!p || p[1] == null || (yLog && p[1] <= 0)) return null
              return s.marker ? (
                <Marker key={s.key} shape={s.marker} x={x(p[0])} y={y(p[1])} fill={s.color} size={10} />
              ) : (
                <circle key={s.key} cx={x(p[0])} cy={y(p[1])} r={4.5} fill={s.color} stroke="hsl(var(--card))" strokeWidth={2} />
              )
            })}
          </g>
        )}
        <rect
          x={M.l}
          y={M.t}
          width={Math.max(0, width - rightPad - M.l)}
          height={height - M.t - M.b}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => setHx(null)}
        />
      </svg>
      {hx != null && (
        <Tip x={x(hx)} y={M.t} width={width}>
          <div className="mb-1 font-medium">{tipTitle ? tipTitle(hx) : xFmt(hx)}</div>
          {series.map((s) => {
            const p = nearest(s, hx)
            return <TipRow key={s.key} color={s.color} marker={s.marker} label={s.label} value={p && p[1] != null ? yFmt(p[1]) : "–"} />
          })}
        </Tip>
      )}
    </div>
  )
}
