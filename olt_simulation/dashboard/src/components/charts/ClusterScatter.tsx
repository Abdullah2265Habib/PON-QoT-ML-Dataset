import { useMemo, useState } from "react"
import { scaleLinear } from "d3-scale"
import { AxisX, GridY, M, Marker, Tip, TipRow, useWidth } from "./core"
import { CLASSES, CLASS_LABEL, CLASS_VAR, type ClassName, type SchemeStyle } from "@/lib/data"

export const CLASS_MARKER: Record<ClassName, SchemeStyle["marker"]> = {
  gaming: "circle",
  video: "square",
  web: "triangle",
  iot: "diamond",
}

export interface AxisSpec {
  key: number // column in the point tuple (1..3)
  label: string
  unit: string
  fmt: (v: number) => string
}

/** Scatter of sampled flows, one marker shape per class, with class centroids on top. */
export function ClusterScatter({
  points,
  xAxis,
  yAxis,
  visible,
  height = 420,
}: {
  points: number[][]
  xAxis: AxisSpec
  yAxis: AxisSpec
  visible: Record<ClassName, boolean>
  height?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hi, setHi] = useState<number | null>(null)
  const xs = points.map((p) => p[xAxis.key])
  const ys = points.map((p) => p[yAxis.key])
  const x = scaleLinear().domain([0, Math.max(...xs)]).range([M.l, width - M.r]).nice()
  const y = scaleLinear().domain([0, Math.max(...ys)]).range([height - M.b, M.t]).nice()

  const shown = useMemo(() => points.map((p, i) => ({ p, i })).filter(({ p }) => visible[CLASSES[p[0]]]), [points, visible])
  const centroids = CLASSES.map((c, k) => {
    const own = points.filter((p) => p[0] === k)
    return {
      c,
      cx: own.reduce((a, p) => a + p[xAxis.key], 0) / own.length,
      cy: own.reduce((a, p) => a + p[yAxis.key], 0) / own.length,
    }
  })

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const mx = e.clientX - r.left + M.l
    const my = e.clientY - r.top + M.t
    let best = -1
    let bd = 14 * 14
    for (const { p, i } of shown) {
      const d = (x(p[xAxis.key]) - mx) ** 2 + (y(p[yAxis.key]) - my) ** 2
      if (d < bd) {
        bd = d
        best = i
      }
    }
    setHi(best >= 0 ? best : null)
  }
  const hp = hi != null ? points[hi] : null

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label={`Sampled flows: ${xAxis.label} against ${yAxis.label}, by traffic class`} className="block">
        <GridY ticks={y.ticks(5)} y={y} x0={M.l} x1={width - M.r} fmt={yAxis.fmt} />
        <AxisX ticks={x.ticks(Math.max(3, Math.floor(width / 110)))} x={x} y0={height - M.b} fmt={xAxis.fmt} title={`${xAxis.label} (${xAxis.unit})`} width={width} />
        <text x={M.l} y={M.t - 2} fontSize={11} fill="var(--ink-2)">
          {yAxis.label} ({yAxis.unit})
        </text>
        <g opacity={0.6}>
          {shown.map(({ p, i }) => {
            const c = CLASSES[p[0]]
            return <Marker key={i} shape={CLASS_MARKER[c]} x={x(p[xAxis.key])} y={y(p[yAxis.key])} size={6} fill={CLASS_VAR[c]} ring="transparent" />
          })}
        </g>
        {centroids.map(({ c, cx, cy }) =>
          visible[c] ? (
            <g key={c} pointerEvents="none">
              <Marker shape={CLASS_MARKER[c]} x={x(cx)} y={y(cy)} size={16} fill={CLASS_VAR[c]} ring="hsl(var(--foreground))" />
              <text x={x(cx) + 13} y={y(cy)} dy="0.33em" fontSize={12} fontWeight={600} fill="hsl(var(--foreground))" stroke="hsl(var(--card))" strokeWidth={3} paintOrder="stroke">
                {CLASS_LABEL[c]}
              </text>
            </g>
          ) : null,
        )}
        {hp && <Marker shape={CLASS_MARKER[CLASSES[hp[0]]]} x={x(hp[xAxis.key])} y={y(hp[yAxis.key])} size={12} fill={CLASS_VAR[CLASSES[hp[0]]]} ring="hsl(var(--foreground))" />}
        <rect x={M.l} y={M.t} width={Math.max(0, width - M.l - M.r)} height={height - M.t - M.b} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHi(null)} />
      </svg>
      {hp && (
        <Tip x={x(hp[xAxis.key])} y={Math.max(M.t, y(hp[yAxis.key]) - 40)} width={width}>
          <TipRow color={CLASS_VAR[CLASSES[hp[0]]]} marker={CLASS_MARKER[CLASSES[hp[0]]]} label="Class" value={CLASS_LABEL[CLASSES[hp[0]]]} />
          <TipRow label="Packet size" value={`${hp[1].toFixed(0)} B`} />
          <TipRow label="Packet rate" value={`${hp[2].toFixed(0)} pkt/s`} />
          <TipRow label="Traffic rate" value={`${hp[3].toFixed(2)} Mbps`} />
        </Tip>
      )}
    </div>
  )
}
