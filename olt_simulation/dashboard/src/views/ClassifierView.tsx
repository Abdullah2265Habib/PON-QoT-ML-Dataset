import { useState } from "react"
import { Panel, Segmented } from "@/components/shell"
import { LineChart } from "@/components/charts/LineChart"
import { CLASSES, CLASS_LABEL, CLASS_VAR, MODELS, fmt, type ClassName, type MlData, type Scenario } from "@/lib/data"
import { cn } from "@/lib/utils"

function Confusion({ m, pct = false, compact = false, predLabel = "Predicted by the OLT" }: { m: number[][]; pct?: boolean; compact?: boolean; predLabel?: string }) {
  const rowSum = m.map((r) => r.reduce((a, b) => a + b, 0))
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-separate border-spacing-[3px] text-[13px]", compact ? "min-w-[320px]" : "min-w-[360px]")} aria-label="Confusion matrix: rows are true class, columns are predicted class">
        <thead>
          <tr>
            <th className={compact ? "w-[64px]" : "w-[84px]"} />
            <th colSpan={4} className="pb-1 text-left text-[12px] font-medium text-muted-foreground">
              {predLabel}
            </th>
            <th />
          </tr>
          <tr className="text-[12px] text-muted-foreground">
            <th className="text-left font-medium">True class</th>
            {CLASSES.map((c) => (
              <th key={c} className="pb-1 font-medium">
                {CLASS_LABEL[c]}
              </th>
            ))}
            <th className="pb-1 text-right font-medium">Recall</th>
          </tr>
        </thead>
        <tbody>
          {m.map((row, i) => (
            <tr key={i}>
              <th className="whitespace-nowrap pr-2 text-left font-normal">
                <span className="mr-1.5 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[CLASSES[i]] }} />
                {CLASS_LABEL[CLASSES[i]]}
              </th>
              {row.map((v, j) => {
                // Shade by share of the true class, so matrices with different totals compare.
                const t = rowSum[i] ? v / rowSum[i] : 0
                const dark = t > 0.55
                return (
                  <td
                    key={j}
                    className={cn("num rounded-[4px] text-center", compact ? "h-10 text-[13px]" : "h-12 text-[14px]", i === j && "font-semibold")}
                    style={{
                      background: `color-mix(in oklab, var(--seq-hi) ${Math.round(8 + t * 92)}%, var(--seq-lo))`,
                      color: dark ? "#fff" : "hsl(var(--foreground))",
                    }}
                    title={`${v.toLocaleString()} ${CLASS_LABEL[CLASSES[i]]} samples predicted as ${CLASS_LABEL[CLASSES[j]]} (${(t * 100).toFixed(1)}%)`}
                  >
                    {pct ? `${(t * 100).toFixed(t >= 0.995 || t === 0 ? 0 : 1)}` : v.toLocaleString()}
                  </td>
                )
              })}
              <td className="num pl-2 text-right">{rowSum[i] ? `${((row[i] / rowSum[i]) * 100).toFixed(0)}%` : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OfflineMatrices({ ml }: { ml: MlData | null }) {
  const [mode, setMode] = useState<"count" | "pct">("pct")
  return (
    <Panel
      title="Offline confusion matrices"
      sub={ml ? `The paper's three models on the 30% hold-out test set (${ml.testSize.toLocaleString()} samples, seed 42)` : "Loading model results"}
      actions={<Segmented name="cm-mode" label="Cell values" value={mode} options={["pct", "count"] as const} onChange={setMode} render={(v) => (v === "pct" ? "Row %" : "Counts")} />}
    >
      {!ml ? (
        <div className="m-4 h-[220px] animate-pulse rounded-md bg-muted" aria-busy="true" />
      ) : (
        <div className="grid gap-0 xl:grid-cols-3">
          {MODELS.map((name, i) => {
            const m = ml.models[name]
            return (
              <div key={name} className={cn("min-w-0 px-3 pb-4 pt-3", i > 0 && "border-t xl:border-l xl:border-t-0")}>
                <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                  <h3 className="text-[14px] font-semibold">
                    {name}
                    {name === "Random Forest" && <span className="ml-2 text-[11px] font-normal text-muted-foreground">runs in the OLT</span>}
                  </h3>
                  <span className="text-[12px] text-muted-foreground">
                    accuracy <span className="num text-foreground">{(m.testAccuracy * 100).toFixed(2)}%</span>
                  </span>
                </div>
                <Confusion m={m.confusion} pct={mode === "pct"} compact predLabel={`Predicted by ${name}`} />
              </div>
            )
          })}
        </div>
      )}
      <p className="border-t px-4 py-2.5 text-[12px] text-muted-foreground">
        Rows are the true class, columns the prediction. Shading is the share of each true class, so the three models compare directly. Gaming and web
        overlap most because their packet sizes and rates overlap in the dataset.
      </p>
    </Panel>
  )
}

export function ClassifierView({ s, models }: { s: Scenario; models: MlData | null }) {
  const c = s.classifier
  const ml = s.schemes["ML-QoS DBA"].perFlow
  const wrong = ml.filter((f) => f.class !== f.pred)
  const right = ml.filter((f) => f.class === f.pred)
  const rate = (xs: typeof ml) => (xs.length ? (xs.filter((f) => f.sla_ok).length / xs.length) * 100 : null)
  const [sort, setSort] = useState<"rate" | "delay">("rate")
  const rows = [...wrong].sort((a, b) => (sort === "rate" ? b.rate_mbps - a.rate_mbps : (b.p95_delay_ms ?? 0) - (a.p95_delay_ms ?? 0)))

  // Pairs of confusion, most common first.
  const pairs: { t: ClassName; p: ClassName; n: number }[] = []
  c.confusion.forEach((r, i) => r.forEach((n, j) => i !== j && n > 0 && pairs.push({ t: CLASSES[i], p: CLASSES[j], n })))
  pairs.sort((a, b) => b.n - a.n)

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Online confusion matrix" sub={`Final decision for each of ${s.flows} flows, from features the OLT measured on live traffic`}>
          <div className="px-3 pb-4 pt-3">
            <Confusion m={c.confusion} />
            {pairs.length > 0 && (
              <p className="mt-3 text-[12px] text-muted-foreground">
                Most common error:{" "}
                <span className="text-foreground">
                  {CLASS_LABEL[pairs[0].t]} read as {CLASS_LABEL[pairs[0].p]}
                </span>{" "}
                ({pairs[0].n} flows).
              </p>
            )}
          </div>
        </Panel>
        <Panel title="Accuracy as the observation window grows" sub={`Re-classified every ${s.config.warmupMs} ms on everything seen so far`}>
          <div className="px-3 pb-3 pt-3">
            <LineChart
              ariaLabel="Online classifier accuracy against observation time"
              series={[
                {
                  key: "acc",
                  label: "Online (OLT)",
                  color: "var(--s-ml)",
                  marker: "circle",
                  emphasis: true,
                  points: c.history.map((h) => [h.time_ms, h.accuracy]),
                },
              ]}
              showMarkers
              step
              xDomain={[0, s.config.durationS * 1000]}
              yDomain={[0.4, 1]}
              yFmt={(v) => `${Math.round(v * 100)}%`}
              xFmt={(v) => v.toLocaleString()}
              xTitle="time observed (ms)"
              refs={[{ axis: "y", value: c.offline, label: `Offline test accuracy ${(c.offline * 100).toFixed(1)}% (paper)` }]}
              tipTitle={(v) => `after ${v.toLocaleString()} ms`}
              height={290}
            />
          </div>
        </Panel>
      </div>

      <OfflineMatrices ml={models} />

      <Panel title="What misclassification costs" sub="ML-QoS DBA, this scenario">
        <div className="grid gap-0 border-b sm:grid-cols-3">
          {[
            ["Misclassified flows", `${wrong.length} of ${ml.length}`, `${((wrong.length / ml.length) * 100).toFixed(1)}% of flows`],
            ["SLA met when classified right", fmt.pct(rate(right), 0), `${right.length} flows`],
            ["SLA met when misclassified", fmt.pct(rate(wrong), 0), `${wrong.length} flows`],
          ].map(([k, v, sub], i) => (
            <div key={k} className={cn("px-4 py-3.5", i > 0 && "border-t sm:border-l sm:border-t-0")}>
              <div className="label">{k}</div>
              <div className="cond num mt-0.5 text-[26px] font-semibold leading-8">{v}</div>
              <div className="text-[12px] text-muted-foreground">{sub}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <h3 className="text-[13px] font-semibold">Misclassified flows</h3>
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <label htmlFor="mis-sort">Sort by</label>
            <select id="mis-sort" value={sort} onChange={(e) => setSort(e.target.value as "rate" | "delay")} className="h-8 rounded-md border bg-card px-2 text-[13px] text-foreground">
              <option value="rate">Bit rate</option>
              <option value="delay">p95 delay</option>
            </select>
          </div>
        </div>
        <div className="max-h-[360px] overflow-auto px-1 pb-2 pt-1">
          {rows.length === 0 ? (
            <p className="px-3 py-6 text-[13px] text-muted-foreground">Every flow was classified correctly in this scenario.</p>
          ) : (
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="sticky top-0 bg-card">
                <tr className="text-[12px] text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Flow</th>
                  <th className="px-3 py-2 text-left font-medium">ONU</th>
                  <th className="px-3 py-2 text-left font-medium">True → predicted</th>
                  <th className="px-3 py-2 text-right font-medium">Rate Mbps</th>
                  <th className="px-3 py-2 text-right font-medium">p95 ms</th>
                  <th className="px-3 py-2 text-right font-medium">Loss %</th>
                  <th className="px-3 py-2 text-right font-medium">SLA</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.flow} className="border-t">
                    <td className="num px-3 py-1.5">{f.flow}</td>
                    <td className="num px-3 py-1.5">{f.onu}</td>
                    <td className="px-3 py-1.5">
                      <span className="mr-1 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[f.class] }} />
                      {CLASS_LABEL[f.class]} <span className="text-muted-foreground">→</span>{" "}
                      <span className="mr-1 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[f.pred] }} />
                      {CLASS_LABEL[f.pred]}
                    </td>
                    <td className="num px-3 py-1.5 text-right">{f.rate_mbps.toFixed(2)}</td>
                    <td className="num px-3 py-1.5 text-right">{fmt.ms(f.p95_delay_ms)}</td>
                    <td className="num px-3 py-1.5 text-right">{(f.loss * 100).toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right">{f.sla_ok ? "Met" : <span className="font-medium text-[var(--st-los)]">Missed</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Panel>
    </div>
  )
}
