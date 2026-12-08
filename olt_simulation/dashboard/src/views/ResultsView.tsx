import { useState } from "react"
import { Panel, SchemeKey, SchemePicker, Segmented } from "@/components/shell"
import { DelayDots, GroupedColumns } from "@/components/charts/Compare"
import { LineChart } from "@/components/charts/LineChart"
import { LegendItem, fmtLog } from "@/components/charts/core"
import { CLASSES, CLASS_LABEL, CLASS_VAR, SCHEMES, SCHEME_STYLE, fmt, type ClassName, type Scenario, type SchemeName } from "@/lib/data"
import { cn } from "@/lib/utils"

type Col = { key: keyof Scenario["schemes"][SchemeName]["summary"]; label: string; unit: string; better: "hi" | "lo"; f: (v: number) => string }
const COLS: Col[] = [
  { key: "sla_ok_pct", label: "Flows meeting SLA", unit: "%", better: "hi", f: (v) => v.toFixed(1) },
  { key: "gaming_p95_ms", label: "Gaming p95", unit: "ms", better: "lo", f: (v) => fmt.ms(v) },
  { key: "mean_delay_ms", label: "Mean delay", unit: "ms", better: "lo", f: (v) => fmt.ms(v) },
  { key: "loss_pct", label: "Loss", unit: "%", better: "lo", f: (v) => v.toFixed(2) },
  { key: "throughput_mbps", label: "Delivered", unit: "Mbps", better: "hi", f: (v) => v.toFixed(0) },
  { key: "utilization_pct", label: "Utilisation", unit: "%", better: "hi", f: (v) => v.toFixed(1) },
]

function SchemeLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {SCHEMES.map((s) => (
        <LegendItem key={s} color={SCHEME_STYLE[s].color} marker={SCHEME_STYLE[s].marker} dash={SCHEME_STYLE[s].dash} label={SCHEME_STYLE[s].short} />
      ))}
    </div>
  )
}

export function ResultsView({ s, scheme, setScheme }: { s: Scenario; scheme: SchemeName; setScheme: (v: SchemeName) => void }) {
  const [cls, setCls] = useState<ClassName>("gaming")
  const pc = (sc: SchemeName) => Object.fromEntries(s.schemes[sc].perClass.map((r) => [r.class, r])) as Record<ClassName, Scenario["schemes"][SchemeName]["perClass"][number]>
  const sla = Object.fromEntries(SCHEMES.map((sc) => [sc, Object.fromEntries(CLASSES.map((c) => [c, pc(sc)[c]?.sla_ok_pct ?? null]))])) as Record<SchemeName, Record<ClassName, number | null>>
  const p95 = Object.fromEntries(SCHEMES.map((sc) => [sc, Object.fromEntries(CLASSES.map((c) => [c, pc(sc)[c]?.p95_delay_ms ?? null]))])) as Record<SchemeName, Record<ClassName, number | null>>

  const best = (c: Col) => {
    const vs = SCHEMES.map((sc) => s.schemes[sc].summary[c.key] as number)
    return c.better === "hi" ? Math.max(...vs) : Math.min(...vs)
  }
  const cdfMax = Math.max(...SCHEMES.flatMap((sc) => s.schemes[sc].cdf[cls].map((p) => p[0])))
  const cdfMin = Math.min(...SCHEMES.flatMap((sc) => s.schemes[sc].cdf[cls].map((p) => p[0])))

  return (
    <div className="grid gap-4">
      <Panel title="Scheme comparison" sub="Whole-network results for this scenario. Best value per column in bold.">
        <div className="overflow-x-auto px-1 pb-2 pt-2">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted-foreground">
                <th className="px-3 py-2 font-medium">DBA scheme</th>
                {COLS.map((c) => (
                  <th key={c.key} className="px-3 py-2 text-right font-medium">
                    {c.label} <span className="font-normal">({c.unit})</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SCHEMES.map((sc) => {
                const sm = s.schemes[sc].summary
                return (
                  <tr key={sc} className={cn("border-t", sc === "ML-QoS DBA" && "bg-primary/[0.06]")}>
                    <td className="px-3 py-2.5">
                      <SchemeKey scheme={sc} bold={sc === "ML-QoS DBA"} />
                    </td>
                    {COLS.map((c, i) => {
                      const v = sm[c.key] as number
                      const isBest = Math.abs(v - best(c)) < 1e-9
                      return (
                        <td key={c.key} className={cn("num px-3 py-2.5 text-right", isBest && "font-semibold")}>
                          {i === 0 ? (
                            <span className="inline-flex items-center justify-end gap-2">
                              <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:inline-block" aria-hidden>
                                <span className="block h-full rounded-full" style={{ width: `${v}%`, background: SCHEME_STYLE[sc].color }} />
                              </span>
                              {c.f(v)}
                            </span>
                          ) : (
                            c.f(v)
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Flows meeting their SLA" sub="Share of flows in each class with p95 delay and loss inside target. ML-QoS values labelled.">
          <div className="px-3 pb-3 pt-3">
            <GroupedColumns values={sla} />
            <div className="mt-2 pl-1">
              <SchemeLegend />
            </div>
          </div>
        </Panel>
        <Panel title="p95 upstream delay against target" sub="Each mark is one scheme. The shaded band is inside the SLA.">
          <div className="px-3 pb-3 pt-3">
            <DelayDots values={p95} targets={s.config.slaP95Ms} />
            <div className="mt-2 pl-1">
              <SchemeLegend />
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="Delay distribution"
          sub="Byte-weighted CDF of upstream delay"
          actions={<Segmented name="cdfcls" label="Service class" value={cls} options={CLASSES} onChange={setCls} render={(c) => CLASS_LABEL[c]} />}
        >
          <div className="px-3 pb-3 pt-3">
            <LineChart
              ariaLabel={`Delay CDF for ${CLASS_LABEL[cls]} traffic, all schemes`}
              series={SCHEMES.map((sc) => ({
                key: sc,
                label: SCHEME_STYLE[sc].short,
                color: SCHEME_STYLE[sc].color,
                dash: SCHEME_STYLE[sc].dash,
                marker: SCHEME_STYLE[sc].marker,
                emphasis: sc === "ML-QoS DBA",
                points: s.schemes[sc].cdf[cls],
              }))}
              xLog
              xDomain={[Math.max(0.01, 10 ** Math.floor(Math.log10(Math.max(cdfMin, 0.01)))), 10 ** Math.ceil(Math.log10(Math.max(cdfMax, 1)))]}
              yDomain={[0, 1]}
              xFmt={fmtLog}
              yFmt={(v) => `${Math.round(v * 100)}%`}
              xTitle="delay (ms, log)"
              refs={[{ axis: "x", value: s.config.slaP95Ms[cls], label: `SLA ${s.config.slaP95Ms[cls]} ms` }, { axis: "y", value: 0.95, label: "p95" }]}
              tipTitle={(v) => `≤ ${fmt.ms(v)} ms`}
              height={300}
            />
            <div className="mt-2 pl-1">
              <SchemeLegend />
            </div>
          </div>
        </Panel>
        <Panel title="Per-class detail" sub={scheme} actions={<SchemePicker value={scheme} onChange={setScheme} />}>
          <div className="overflow-x-auto px-1 pb-2 pt-2">
            <table className="w-full min-w-[420px] text-[13px]">
              <thead>
                <tr className="text-[12px] text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Class</th>
                  <th className="px-3 py-2 text-right font-medium">Flows</th>
                  <th className="px-3 py-2 text-right font-medium">Mbps</th>
                  <th className="px-3 py-2 text-right font-medium">p95 ms</th>
                  <th className="px-3 py-2 text-right font-medium">Jitter ms</th>
                  <th className="px-3 py-2 text-right font-medium">Loss %</th>
                  <th className="px-3 py-2 text-right font-medium">SLA %</th>
                </tr>
              </thead>
              <tbody>
                {s.schemes[scheme].perClass.map((r) => {
                  const miss = (r.p95_delay_ms ?? 0) > r.sla_target_ms
                  return (
                    <tr key={r.class} className="border-t">
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className="mr-2 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[r.class] }} />
                        {CLASS_LABEL[r.class]}
                      </td>
                      <td className="num px-3 py-2 text-right">{r.flows}</td>
                      <td className="num px-3 py-2 text-right">{r.throughput_mbps.toFixed(0)}</td>
                      <td className={cn("num px-3 py-2 text-right", miss && "font-semibold text-[var(--st-los)]")} title={miss ? `Above the ${r.sla_target_ms} ms target` : undefined}>
                        {fmt.ms(r.p95_delay_ms)}
                        {miss && <span className="sr-only"> (above target)</span>}
                      </td>
                      <td className="num px-3 py-2 text-right">{fmt.ms(r.jitter_ms)}</td>
                      <td className="num px-3 py-2 text-right">{r.loss_pct.toFixed(2)}</td>
                      <td className="num px-3 py-2 text-right">{r.sla_ok_pct.toFixed(0)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="px-3 pt-2 text-[12px] text-muted-foreground">p95 values above the class target are shown in red and bold.</p>
          </div>
        </Panel>
      </div>
    </div>
  )
}
