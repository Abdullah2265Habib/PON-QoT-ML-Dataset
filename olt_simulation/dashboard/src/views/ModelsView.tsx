import { Panel } from "@/components/shell"
import { LineChart } from "@/components/charts/LineChart"
import { LegendItem } from "@/components/charts/core"
import { CLASSES, CLASS_LABEL, CLASS_VAR, MODELS, type MlData, type ModelName } from "@/lib/data"
import { cn } from "@/lib/utils"

const TRAIN = { color: "var(--ink-2)", dash: "5 4", marker: "square" as const }
const VAL = { color: "var(--s-ml)", marker: "circle" as const }

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`

/** Train F1 and test F1 as two dots on one track; the connector is the gap. */
function Dumbbell({ train, test, lo, hi }: { train: number; test: number; lo: number; hi: number }) {
  const W = 160
  const x = (v: number) => 6 + ((v - lo) / (hi - lo)) * (W - 12)
  return (
    <svg width={W} height={18} aria-hidden className="inline-block align-middle">
      <line x1={6} x2={W - 6} y1={9} y2={9} stroke="var(--grid)" strokeWidth={2} strokeLinecap="round" />
      <line x1={x(test)} x2={x(train)} y1={9} y2={9} stroke="var(--axis)" strokeWidth={3} />
      <rect x={x(train) - 4} y={5} width={8} height={8} rx={1.5} fill={TRAIN.color} stroke="hsl(var(--card))" strokeWidth={2} paintOrder="stroke" />
      <circle cx={x(test)} cy={9} r={4.5} fill={VAL.color} stroke="hsl(var(--card))" strokeWidth={2} paintOrder="stroke" />
    </svg>
  )
}

export function ModelsView({ ml, error }: { ml: MlData | null; error: string | null }) {
  if (error)
    return (
      <div role="alert" className="panel px-5 py-6 text-[14px]">
        <div className="font-semibold">The model results did not load.</div>
        <p className="mt-1 text-muted-foreground">
          {error}. Run <code className="num">python export_ml_data.py</code> in <code className="num">olt_simulation/</code> to create <code className="num">data/ml.json</code>.
        </p>
      </div>
    )
  if (!ml) return <div className="panel h-[520px] animate-pulse" aria-busy="true" aria-label="Loading model results" />

  // One y-scale for all three curves so the panels compare at a glance.
  const vals = MODELS.flatMap((m) => {
    const c = ml.models[m].learningCurve
    return [...c.trainMean.map((v, i) => v + c.trainStd[i]), ...c.valMean.map((v, i) => v - c.valStd[i])]
  })
  const yLo = Math.floor(Math.min(...vals) * 20) / 20
  const yHi = Math.ceil(Math.max(...vals) * 20) / 20
  const sizes = ml.models.KNN.learningCurve.sizes
  const best = MODELS.reduce((a, b) => (ml.models[b].testF1 > ml.models[a].testF1 ? b : a), MODELS[0] as ModelName)
  const f1s = MODELS.flatMap((m) => [ml.models[m].trainF1, ml.models[m].testF1])
  const dLo = Math.floor(Math.min(...f1s) * 50) / 50
  const dHi = Math.ceil(Math.max(...f1s) * 50) / 50

  return (
    <div className="grid gap-4">
      <Panel
        title="Learning curves"
        sub={`Weighted F1 against training-set size. 5-fold stratified CV on the ${ml.trainSize.toLocaleString()}-sample training split, as in the case-study notebook. Bands are ±1 SD across folds.`}
      >
        <div className="flex flex-wrap gap-x-5 gap-y-1 px-4 pt-3">
          <LegendItem color={TRAIN.color} dash={TRAIN.dash} marker={TRAIN.marker} label="Training score" />
          <LegendItem color={VAL.color} marker={VAL.marker} label="Cross-validation score" />
        </div>
        <div className="grid gap-0 xl:grid-cols-3">
          {MODELS.map((name, i) => {
            const c = ml.models[name].learningCurve
            const last = c.sizes.length - 1
            const gap = c.trainMean[last] - c.valMean[last]
            return (
              <div key={name} className={cn("min-w-0 px-3 pb-3 pt-4", i > 0 && "border-t xl:border-l xl:border-t-0")}>
                <div className="flex items-baseline justify-between gap-3 px-1">
                  <h3 className="text-[14px] font-semibold">
                    {name}
                    {name === "Random Forest" && <span className="ml-2 text-[11px] font-normal text-muted-foreground">runs in the OLT</span>}
                  </h3>
                  <span className="text-[12px] text-muted-foreground">
                    final gap <span className="num text-foreground">{(gap * 100).toFixed(1)} pts</span>
                  </span>
                </div>
                <LineChart
                  ariaLabel={`${name} learning curve: training and cross-validation weighted F1 against training-set size`}
                  series={[
                    {
                      key: "train",
                      label: "Training",
                      ...TRAIN,
                      points: c.sizes.map((s, k) => [s, c.trainMean[k]]),
                      band: c.sizes.map((_, k) => [c.trainMean[k] - c.trainStd[k], c.trainMean[k] + c.trainStd[k]]),
                    },
                    {
                      key: "val",
                      label: "Cross-validation",
                      ...VAL,
                      emphasis: true,
                      points: c.sizes.map((s, k) => [s, c.valMean[k]]),
                      band: c.sizes.map((_, k) => [c.valMean[k] - c.valStd[k], c.valMean[k] + c.valStd[k]]),
                    },
                  ]}
                  showMarkers
                  xDomain={[0, Math.ceil(sizes[sizes.length - 1] / 5000) * 5000]}
                  yDomain={[yLo, yHi]}
                  xFmt={(v) => (v >= 1000 ? `${v / 1000}k` : String(v))}
                  yFmt={(v) => pct(v, v * 100 === Math.round(v * 100) ? 0 : 1)}
                  xTitle="training samples"
                  tipTitle={(v) => `${v.toLocaleString()} training samples`}
                  height={270}
                />
              </div>
            )
          })}
        </div>
        <p className="border-t px-4 py-2.5 text-[12px] text-muted-foreground">
          Where the two curves meet, more data will not help much; a wide gap that stays open means the model fits the training set more closely than new data.
        </p>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Training against test" sub={`Fitted on the 70% split, tested on the 30% hold-out (${ml.testSize.toLocaleString()} samples). Best test F1 in bold.`}>
          <div className="overflow-x-auto px-1 pb-2 pt-2">
            <table className="w-full min-w-[620px] text-[13px]">
              <thead>
                <tr className="text-[12px] text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Model</th>
                  <th className="px-3 py-2 text-right font-medium">Train acc.</th>
                  <th className="px-3 py-2 text-right font-medium">Test acc.</th>
                  <th className="px-3 py-2 text-right font-medium">Train F1</th>
                  <th className="px-3 py-2 text-right font-medium">Test F1</th>
                  <th className="px-3 py-2 text-left font-medium">
                    <span className="inline-flex items-center gap-3">
                      F1 gap
                      <span className="inline-flex items-center gap-1 font-normal">
                        <span className="inline-block size-2 rounded-[2px]" style={{ background: TRAIN.color }} /> train
                      </span>
                      <span className="inline-flex items-center gap-1 font-normal">
                        <span className="inline-block size-2 rounded-full" style={{ background: VAL.color }} /> test
                      </span>
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {MODELS.map((name) => {
                  const m = ml.models[name]
                  return (
                    <tr key={name} className="border-t">
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium">{name}</td>
                      <td className="num px-3 py-2.5 text-right">{pct(m.trainAccuracy, 2)}</td>
                      <td className="num px-3 py-2.5 text-right">{pct(m.testAccuracy, 2)}</td>
                      <td className="num px-3 py-2.5 text-right">{pct(m.trainF1, 2)}</td>
                      <td className={cn("num px-3 py-2.5 text-right", name === best && "font-semibold")}>{pct(m.testF1, 2)}</td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-2">
                          <Dumbbell train={m.trainF1} test={m.testF1} lo={dLo} hi={dHi} />
                          <span className="num text-[12px]">{((m.trainF1 - m.testF1) * 100).toFixed(1)} pts</span>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="px-3 pt-2 text-[12px] text-muted-foreground">
              Gap track runs from <span className="num">{pct(dLo, 0)}</span> to <span className="num">{pct(dHi, 0)}</span> weighted F1.
            </p>
          </div>
        </Panel>

        <Panel title="F1 by class on the test set" sub="Hover a cell for precision and recall">
          <div className="overflow-x-auto px-1 pb-2 pt-2">
            <table className="w-full min-w-[360px] text-[13px]">
              <thead>
                <tr className="text-[12px] text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Class</th>
                  {MODELS.map((m) => (
                    <th key={m} className="px-3 py-2 text-right font-medium">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CLASSES.map((c) => {
                  const top = Math.max(...MODELS.map((m) => ml.models[m].perClass[c]["f1-score"]))
                  return (
                    <tr key={c} className="border-t">
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="mr-2 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[c] }} />
                        {CLASS_LABEL[c]}
                      </td>
                      {MODELS.map((m) => {
                        const r = ml.models[m].perClass[c]
                        return (
                          <td
                            key={m}
                            className={cn("num px-3 py-2.5 text-right", r["f1-score"] === top && "font-semibold")}
                            title={`Precision ${pct(r.precision)} · recall ${pct(r.recall)}`}
                          >
                            {pct(r["f1-score"])}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="px-3 pt-2 text-[12px] text-muted-foreground">Best model per class in bold.</p>
          </div>
        </Panel>
      </div>
    </div>
  )
}
