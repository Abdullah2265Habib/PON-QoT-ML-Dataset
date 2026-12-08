import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { SchemeStyle } from "@/lib/data"

/** Width of a container, tracked with ResizeObserver. */
export function useWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export const M = { t: 12, r: 16, b: 34, l: 48 }

export function GridY({
  ticks,
  y,
  x0,
  x1,
  fmt = String,
}: {
  ticks: number[]
  y: (v: number) => number
  x0: number
  x1: number
  fmt?: (v: number) => string
}) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t} transform={`translate(0,${y(t)})`}>
          <line x1={x0} x2={x1} stroke="var(--grid)" strokeWidth={1} />
          <text x={x0 - 8} dy="0.32em" textAnchor="end" className="num" fontSize={11} fill="var(--ink-2)">
            {fmt(t)}
          </text>
        </g>
      ))}
    </g>
  )
}

export function AxisX({
  ticks,
  x,
  y0,
  fmt = String,
  title,
  width,
}: {
  ticks: number[]
  x: (v: number) => number
  y0: number
  fmt?: (v: number) => string
  title?: string
  width: number
}) {
  return (
    <g>
      <line x1={M.l} x2={width - M.r} y1={y0} y2={y0} stroke="var(--axis)" />
      {ticks.map((t) => (
        <text key={t} x={x(t)} y={y0 + 16} textAnchor="middle" className="num" fontSize={11} fill="var(--ink-2)">
          {fmt(t)}
        </text>
      ))}
      {title && (
        <text x={width - M.r} y={y0 + 30} textAnchor="end" fontSize={11} fill="var(--ink-2)">
          {title}
        </text>
      )}
    </g>
  )
}

export function YTitle({ children }: { children: ReactNode }) {
  return <div className="label mb-1">{children}</div>
}

/** Marker glyph; size is the bounding box in px (>= 8). */
export function Marker({
  shape,
  x,
  y,
  size = 9,
  fill,
  ring = "hsl(var(--card))",
}: {
  shape: SchemeStyle["marker"]
  x: number
  y: number
  size?: number
  fill: string
  ring?: string
}) {
  const r = size / 2
  const common = { fill, stroke: ring, strokeWidth: 2, paintOrder: "stroke" as const }
  if (shape === "square") return <rect x={x - r} y={y - r} width={size} height={size} rx={1.5} {...common} />
  if (shape === "diamond")
    return <path d={`M${x},${y - r * 1.3}L${x + r * 1.3},${y}L${x},${y + r * 1.3}L${x - r * 1.3},${y}Z`} {...common} />
  if (shape === "triangle")
    return <path d={`M${x},${y - r * 1.25}L${x + r * 1.2},${y + r * 0.9}L${x - r * 1.2},${y + r * 0.9}Z`} {...common} />
  return <circle cx={x} cy={y} r={r} {...common} />
}

export function LegendItem({
  color,
  label,
  marker,
  dash,
  swatch = "line",
}: {
  color: string
  label: string
  marker?: SchemeStyle["marker"]
  dash?: string
  swatch?: "line" | "box"
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <svg width={22} height={12} aria-hidden className="shrink-0">
        {swatch === "box" ? (
          <rect x={5} y={1} width={11} height={10} rx={2} fill={color} />
        ) : (
          <>
            <line x1={1} x2={21} y1={6} y2={6} stroke={color} strokeWidth={2} strokeDasharray={dash} strokeLinecap="round" />
            {marker && <Marker shape={marker} x={11} y={6} size={8} fill={color} />}
          </>
        )}
      </svg>
      <span className="text-foreground/85">{label}</span>
    </span>
  )
}

/** Floating tooltip inside a relatively positioned chart wrapper. */
export function Tip({
  x,
  y,
  width,
  children,
}: {
  x: number
  y: number
  width: number
  children: ReactNode
}) {
  const left = x > width * 0.6
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 min-w-[150px] rounded-md border bg-popover px-3 py-2 text-[12px] shadow-[0_6px_18px_-6px_rgba(10,20,40,0.35)]"
      style={{
        top: Math.max(0, y - 8),
        left: left ? undefined : x + 14,
        right: left ? width - x + 14 : undefined,
      }}
    >
      {children}
    </div>
  )
}

export function TipRow({ color, label, value, marker }: { color?: string; label: string; value: string; marker?: SchemeStyle["marker"] }) {
  return (
    <div className="flex items-center justify-between gap-4 leading-6">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {color && (
          <svg width={10} height={10} aria-hidden>
            {marker ? <Marker shape={marker} x={5} y={5} size={8} fill={color} ring="transparent" /> : <rect width={10} height={10} rx={2} fill={color} />}
          </svg>
        )}
        {label}
      </span>
      <span className="num text-foreground">{value}</span>
    </div>
  )
}

/** Rounded data-end bar path: 4px radius at the far end, square at the baseline. */
export function barPath(x: number, y0: number, w: number, y1: number, r = 4) {
  const h = y0 - y1
  if (Math.abs(h) < 0.5) return ""
  const up = h > 0
  const rr = Math.min(r, Math.abs(h), w / 2)
  if (up)
    return `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 + rr}V${y0}Z`
  return `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 - rr}V${y0}Z`
}

export const logTicks = (lo: number, hi: number) => {
  const out: number[] = []
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    const v = 10 ** e
    if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v)
  }
  return out
}
export const fmtLog = (v: number) => (v >= 1 ? String(v) : v.toString())
