import { useEffect, useMemo, useRef } from "react"
import { scaleLinear } from "d3-scale"
import { CLASSES, CLASS_VAR, STATUS_VAR, type PlantRow } from "@/lib/data"
import { useWidth } from "./charts/core"

const ROW = 17
const TOP = 34
const OLT_W = 92

type Pt = [number, number]

function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n: number): Pt[] {
  const out: Pt[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ])
  }
  return out
}

/** Polyline + cumulative length, sampled from ONU to OLT. */
function samplePath(pts: Pt[]) {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return { pts, cum, len: cum[cum.length - 1] }
}
function pointAt(p: ReturnType<typeof samplePath>, f: number): Pt {
  const d = f * p.len
  let i = 1
  while (i < p.cum.length - 1 && p.cum[i] < d) i++
  const a = p.pts[i - 1]
  const b = p.pts[i]
  const seg = p.cum[i] - p.cum[i - 1] || 1
  const t = (d - p.cum[i - 1]) / seg
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

export function FibrePlant({
  plant,
  queueKb,
  grantMbps,
  gmax,
  bufferKb,
  playing,
  selected,
  onSelect,
  splitLabel,
}: {
  plant: PlantRow[]
  queueKb: number[][] // N x K at the current frame
  grantMbps: number[] // N at the current frame
  gmax: number
  bufferKb: number
  playing: boolean
  selected: number | null
  onSelect: (onu: number | null) => void
  splitLabel: string
}) {
  const [ref, boxW] = useWidth<HTMLDivElement>(900)
  const width = Math.max(boxW, 600) // below this the plant scrolls inside its panel
  const N = plant.length
  const H = TOP + N * ROW + 18
  const cy = TOP + ((N - 1) * ROW) / 2
  const compact = width < 720
  const colW = compact ? 118 : 226 // id + gauge (+ grant)
  const colX = width - colW
  const gaugeX = colX + 30
  const gaugeW = compact ? 84 : 120
  const SPX = OLT_W + (compact ? 36 : 70)
  const x = useMemo(() => scaleLinear().domain([0, 20]).range([SPX + (compact ? 70 : 120), colX - 24]), [SPX, colX, compact])
  const kmTicks = [0, 5, 10, 15, 20]

  const geo = useMemo(
    () =>
      plant.map((r, i) => {
        const y = TOP + i * ROW
        const xo = x(r.fiber_km)
        const bend = x(0)
        const pts: Pt[] = [[xo, y], [bend, y], ...bezier([bend, y], [bend - (bend - SPX) * 0.55, y], [SPX + (bend - SPX) * 0.45, cy], [SPX, cy], 18), [OLT_W, cy]]
        const d = `M${xo},${y}H${bend}C${bend - (bend - SPX) * 0.55},${y} ${SPX + (bend - SPX) * 0.45},${cy} ${SPX},${cy}`
        return { y, xo, d, path: samplePath(pts) }
      }),
    [plant, x, SPX, cy],
  )

  // Pulses: drawn imperatively so the animation does not re-render React.
  const pulseRef = useRef<SVGGElement>(null)
  const state = useRef({ grant: grantMbps, gmax, playing, t: 0, last: 0 })
  state.current.grant = grantMbps
  state.current.gmax = gmax
  state.current.playing = playing
  const PER = 4

  useEffect(() => {
    const g = pulseRef.current
    if (!g) return
    g.replaceChildren()
    const NS = "http://www.w3.org/2000/svg"
    const dots: SVGCircleElement[] = []
    for (let i = 0; i < N * PER; i++) {
      const c = document.createElementNS(NS, "circle")
      c.setAttribute("fill", "var(--pulse)")
      g.appendChild(c)
      dots.push(c)
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let raf = 0
    const draw = (now: number) => {
      const s = state.current
      const dt = s.last ? Math.min(64, now - s.last) : 16
      s.last = now
      if (s.playing && !reduce) s.t += dt / 2600
      for (let o = 0; o < N; o++) {
        const gm = s.grant[o] ?? 0
        const k = gm <= 0.05 ? 0 : Math.max(1, Math.min(PER, Math.round((gm / (s.gmax || 1)) * PER + 0.5)))
        const r = gm <= 0 ? 0 : 1.6 + 2.6 * Math.sqrt(gm / (s.gmax || 1))
        for (let j = 0; j < PER; j++) {
          const c = dots[o * PER + j]
          if (j >= k) {
            c.setAttribute("r", "0")
            continue
          }
          const f = (s.t + j / k + o * 0.137) % 1
          const [px, py] = pointAt(geo[o].path, f)
          c.setAttribute("cx", px.toFixed(1))
          c.setAttribute("cy", py.toFixed(1))
          c.setAttribute("r", r.toFixed(2))
          c.setAttribute("opacity", (0.55 + 0.45 * Math.sin(Math.PI * f)).toFixed(2))
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [geo, N])

  return (
    <div ref={ref} className="relative w-full overflow-x-auto">
      <svg width={width} height={H} role="img" aria-label="Fibre plant: OLT, splitter and ONUs placed by fibre length, with upstream traffic" className="block">
        {/* distance scale */}
        <g>
          {kmTicks.map((k) => (
            <g key={k}>
              <line x1={x(k)} x2={x(k)} y1={TOP - 14} y2={H - 14} stroke="var(--grid)" />
              <text x={x(k)} y={TOP - 20} textAnchor="middle" className="num" fontSize={11} fill="var(--ink-2)">
                {k}
                {k === 20 ? " km" : ""}
              </text>
            </g>
          ))}
          {!compact && (
            <text x={x(0) - 8} y={TOP - 20} textAnchor="end" fontSize={11} fill="var(--ink-2)">
              Fibre length
            </text>
          )}
        </g>

        {/* column headers */}
        <text x={colX} y={TOP - 20} fontSize={11} fill="var(--ink-2)">ONU</text>
        <text x={gaugeX} y={TOP - 20} fontSize={11} fill="var(--ink-2)">Queue (0–{bufferKb.toLocaleString()} KB)</text>
        {!compact && (
          <text x={width - 4} y={TOP - 20} textAnchor="end" fontSize={11} fill="var(--ink-2)">Grant Mbps</text>
        )}

        {/* feeder */}
        <line x1={OLT_W} x2={SPX} y1={cy} y2={cy} stroke="var(--axis)" strokeWidth={3} />

        {/* drop fibres */}
        {plant.map((r, i) => {
          const sel = selected === r.onu
          const ok = r.status === "OK"
          return (
            <path
              key={r.onu}
              d={geo[i].d}
              fill="none"
              stroke={sel ? "hsl(var(--primary))" : ok ? "var(--fibre)" : STATUS_VAR[r.status]}
              strokeWidth={sel ? 2 : ok ? 1.25 : 1.75}
              strokeDasharray={r.status === "LOS" ? "3 4" : undefined}
            />
          )
        })}

        <g ref={pulseRef} pointerEvents="none" />

        {/* OLT */}
        <g>
          <rect x={6} y={cy - 46} width={OLT_W - 6} height={92} rx={5} fill="var(--rail)" />
          <text x={6 + (OLT_W - 6) / 2} y={cy - 22} textAnchor="middle" className="cond" fontWeight={600} fontSize={15} fill="var(--rail-fg)">
            OLT
          </text>
          <text x={6 + (OLT_W - 6) / 2} y={cy - 2} textAnchor="middle" fontSize={10.5} fill="var(--rail-muted)">
            DBA every
          </text>
          <text x={6 + (OLT_W - 6) / 2} y={cy + 12} textAnchor="middle" fontSize={10.5} fill="var(--rail-muted)">
            1 ms
          </text>
          <text x={6 + (OLT_W - 6) / 2} y={cy + 32} textAnchor="middle" fontSize={10.5} fill="var(--rail-fg)">
            RF classifier
          </text>
        </g>
        {/* splitter */}
        <g>
          <path d={`M${SPX - 9},${cy - 13}L${SPX + 9},${cy}L${SPX - 9},${cy + 13}Z`} fill="hsl(var(--card))" stroke="hsl(var(--foreground))" strokeWidth={1.5} />
          <text x={SPX} y={cy + 30} textAnchor="middle" className="num" fontSize={11} fill="var(--ink-2)">
            {splitLabel}
          </text>
        </g>

        {/* ONU rows */}
        {plant.map((r, i) => {
          const { y, xo } = geo[i]
          const sel = selected === r.onu
          const q = queueKb[i] ?? [0, 0, 0, 0]
          let acc = 0
          return (
            <g
              key={r.onu}
              className="cursor-pointer"
              onClick={() => onSelect(sel ? null : r.onu)}
              tabIndex={0}
              role="button"
              aria-pressed={sel}
              aria-label={`ONU ${r.onu}, ${r.fiber_km} km, ${r.status}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  onSelect(sel ? null : r.onu)
                }
              }}
            >
              <rect x={x(0) - 6} y={y - ROW / 2} width={width - x(0) + 6} height={ROW} fill={sel ? "hsl(var(--primary) / 0.08)" : "transparent"} />
              <line x1={xo + 6} x2={colX - 6} y1={y} y2={y} stroke="var(--grid)" strokeDasharray="1 3" />
              <rect x={xo - 5} y={y - 5} width={10} height={10} rx={2} fill={r.status === "OK" ? "hsl(var(--card))" : STATUS_VAR[r.status]} stroke={sel ? "hsl(var(--primary))" : r.status === "OK" ? "hsl(var(--foreground))" : STATUS_VAR[r.status]} strokeWidth={1.5} />
              <text x={colX} y={y} dy="0.33em" className="num" fontSize={11} fill={sel ? "hsl(var(--primary))" : "hsl(var(--foreground))"} fontWeight={sel ? 600 : 400}>
                {String(r.onu).padStart(2, "0")}
              </text>
              <rect x={gaugeX} y={y - 4} width={gaugeW} height={8} rx={2} fill="var(--grid)" />
              {CLASSES.map((c, k) => {
                const w = Math.max(0, Math.min(1, q[k] / bufferKb)) * gaugeW
                const x0 = gaugeX + acc
                acc += w
                if (w < 0.5) return null
                return <rect key={c} x={x0} y={y - 4} width={Math.max(0, w - (acc < gaugeW ? 1 : 0))} height={8} fill={CLASS_VAR[c]} />
              })}
              {!compact && (
                <text x={width - 4} y={y} dy="0.33em" textAnchor="end" className="num" fontSize={11} fill={grantMbps[i] > 0 ? "hsl(var(--foreground))" : "var(--ink-2)"}>
                  {r.status === "LOS" ? "LOS" : grantMbps[i].toFixed(1)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
