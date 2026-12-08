import { useEffect, useMemo, useState } from "react"
import { Layers, Pause, Play, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FibrePlant } from "@/components/FibrePlant"
import { MarginColumns, ThroughputArea } from "@/components/charts/PlantCharts"
import { LegendItem } from "@/components/charts/core"
import { Panel, SchemePicker, StatusBadge } from "@/components/shell"
import { CLASSES, CLASS_LABEL, CLASS_VAR, STATUS_VAR, fmt, type OnuStatus, type Scenario, type SchemeName } from "@/lib/data"

const STATUSES: OnuStatus[] = ["OK", "Low margin", "Degraded", "LOS"]

export function NetworkView({
  s,
  scheme,
  setScheme,
  faults,
  setFaults,
}: {
  s: Scenario
  scheme: SchemeName
  setScheme: (v: SchemeName) => void
  faults: string
  setFaults: (v: string) => void
}) {
  const d = s.schemes[scheme]
  const F = s.frameTimesMs.length
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => setFrame((f) => (f + 1) % F), 140)
    return () => window.clearInterval(id)
  }, [playing, F])
  useEffect(() => setFrame((f) => Math.min(f, F - 1)), [F])

  const gmax = useMemo(() => Math.max(1e-9, ...d.frames.grantMbps.flat()), [d])
  // Queue gauges share one scale: the largest per-ONU queue in this run, rounded up.
  const qScale = useMemo(() => {
    const m = Math.max(1, ...d.frames.queueKb.flatMap((fr) => fr.map((r) => r.reduce((a, b) => a + b, 0))))
    const step = m > 200 ? 64 : m > 40 ? 16 : 4
    return Math.min(s.config.bufferKb, Math.ceil(m / step) * step)
  }, [d, s.config.bufferKb])
  const tMs = s.frameTimesMs[frame] ?? 0
  const counts = STATUSES.map((st) => s.plant.filter((p) => p.status === st).length)
  const sel = selected != null ? s.plant.find((p) => p.onu === selected) : null
  const selIdx = sel ? s.plant.indexOf(sel) : -1
  const queueNow = d.frames.queueKb[frame] ?? []
  const totalQueue = queueNow.reduce((a, r) => a + r.reduce((x, y) => x + y, 0), 0)
  const servedNow = d.frames.grantMbps[frame]?.reduce((a, b) => a + b, 0) ?? 0

  return (
    <div className="grid gap-4">
      <Panel
        title="Fibre plant"
        sub="ONUs sit at their real fibre distance. Pulses are upstream grants; the bar at right is each ONU's queue by service class, scaled to the largest queue in this run."
        actions={<SchemePicker value={scheme} onChange={setScheme} />}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5">
          <div className="flex items-center gap-1">
            <Button size="sm" variant="default" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause animation" : "Play animation"} className="w-[84px]">
              {playing ? <Pause /> : <Play />}
              {playing ? "Pause" : "Play"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFrame(0)} aria-label="Back to t = 0">
              <RotateCcw />
            </Button>
          </div>
          <label htmlFor="scrub" className="sr-only">
            Simulation time
          </label>
          <input
            id="scrub"
            type="range"
            min={0}
            max={F - 1}
            value={frame}
            onChange={(e) => {
              setPlaying(false)
              setFrame(Number(e.target.value))
            }}
            className="h-1.5 min-w-[140px] flex-1 cursor-pointer accent-[hsl(var(--primary))]"
          />
          <div className="flex items-baseline gap-4 text-[12px] text-muted-foreground">
            <span>
              t <span className="num text-[13px] text-foreground">{tMs.toLocaleString().padStart(5, " ")} ms</span>
            </span>
            <span className="hidden sm:inline">
              queued <span className="num text-[13px] text-foreground">{(totalQueue / 1024).toFixed(2)} MB</span>
            </span>
            <span className="hidden sm:inline">
              granted <span className="num text-[13px] text-foreground">{servedNow.toFixed(0)} Mbps</span>
            </span>
          </div>
        </div>
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 px-3 pb-3 pt-4">
            <FibrePlant
              plant={s.plant}
              queueKb={queueNow}
              grantMbps={d.frames.grantMbps[frame] ?? []}
              gmax={gmax}
              bufferKb={qScale}
              playing={playing}
              selected={selected}
              onSelect={setSelected}
              splitLabel={`1:${s.config.nOnus}`}
            />
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 pl-1">
              {CLASSES.map((c) => (
                <LegendItem key={c} swatch="box" color={CLASS_VAR[c]} label={CLASS_LABEL[c]} />
              ))}
            </div>
          </div>
          <aside className="border-t p-4 xl:border-l xl:border-t-0">
            {sel ? (
              <div className="grid gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="cond text-[18px] font-semibold">ONU {String(sel.onu).padStart(2, "0")}</h3>
                  <StatusBadge status={sel.status} />
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
                  {[
                    ["Fibre", `${sel.fiber_km} km`],
                    ["Rx power", `${sel.rx_power_dbm.toFixed(2)} dBm`],
                    ["Margin", `${fmt.db(sel.margin_db)} dB`],
                    ["BER", fmt.ber(sel.ber)],
                    ["Link loss", `${sel.link_loss_db.toFixed(1)} dB`],
                    ["Fault", sel.fault_db ? `+${sel.fault_db} dB` : "none"],
                    ["Propagation", `${(sel.prop_delay_ms * 1000).toFixed(0)} µs`],
                    ["Grant now", `${(d.frames.grantMbps[frame]?.[selIdx] ?? 0).toFixed(1)} Mbps`],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="num text-[13px]">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div>
                  <div className="label mb-1.5">Flows and queue now</div>
                  <table className="w-full text-[12px]">
                    <tbody>
                      {CLASSES.map((c, k) => (
                        <tr key={c} className="border-t">
                          <td className="py-1">
                            <span className="mr-1.5 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: CLASS_VAR[c] }} />
                            {CLASS_LABEL[c]}
                          </td>
                          <td className="num py-1 text-right">{sel.mix[k]} flows</td>
                          <td className="num py-1 text-right">{(queueNow[selIdx]?.[k] ?? 0).toFixed(0)} KB</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button size="sm" variant="outline" onClick={() => setSelected(null)}>
                  Clear selection
                </Button>
              </div>
            ) : (
              <div className="grid gap-4">
                <div>
                  <div className="label mb-2">Optical state</div>
                  <ul className="grid gap-1.5">
                    {STATUSES.map((st, i) => (
                      <li key={st} className="flex items-center justify-between text-[13px]">
                        <span className="flex items-center gap-2">
                          <span className="inline-block size-2.5 rounded-sm" style={{ background: STATUS_VAR[st] }} />
                          {st}
                          <span className="text-[11px] text-muted-foreground">
                            {st === "OK" ? "≥ 3 dB" : st === "Low margin" ? "0 to 3 dB" : st === "Degraded" ? "−4 to 0 dB" : "< −4 dB"}
                          </span>
                        </span>
                        <span className="num">{counts[i]}</span>
                      </li>
                    ))}
                  </ul>
                  {faults === "mix" ? (
                    <p className="mt-3 rounded-md border border-dashed px-3 py-2 text-[12px] leading-relaxed text-muted-foreground">
                      Preset: six ONUs carry fibre faults of{" "}
                      <span className="num text-foreground">
                        {Array.isArray(s.config.faultExtraDb) ? s.config.faultExtraDb.join(", ") : s.config.faultExtraDb} dB
                      </span>
                      , so every optical state appears. LOS ONUs cannot transmit.
                    </p>
                  ) : (
                    <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => setFaults("mix")}>
                      <Layers />
                      Show every optical state
                    </Button>
                  )}
                </div>
                <p className="text-[12px] leading-relaxed text-muted-foreground">
                  Select an ONU on the plant or the margin chart to inspect its link budget, flows and queue.
                </p>
                <div className="rounded-md bg-muted px-3 py-2.5 text-[12px] leading-relaxed">
                  <div className="label mb-1">Link budget</div>
                  <span className="num">{s.config.txPowerDbm} dBm</span> launch − <span className="num">{s.config.fiberLossDbPerKm} dB/km</span> fibre −{" "}
                  <span className="num">{s.config.splitterDb} dB</span> splitter − <span className="num">{s.config.connectorDb} dB</span> connectors, against{" "}
                  <span className="num">{s.config.rxSensitivityDbm} dBm</span> OLT sensitivity.
                </div>
              </div>
            )}
          </aside>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Upstream throughput by true class" sub={`${scheme}, 20 ms average. The rose line follows the animation.`}>
          <div className="px-3 pb-3 pt-3">
            <ThroughputArea data={d.throughput} stepMs={s.throughputStepMs} usable={s.config.usableMbps} playheadMs={tMs} />
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-1">
              {CLASSES.map((c) => (
                <LegendItem key={c} swatch="box" color={CLASS_VAR[c]} label={CLASS_LABEL[c]} />
              ))}
            </div>
          </div>
        </Panel>
        <Panel title="Optical margin per ONU" sub="Received power above OLT sensitivity (dB)">
          <div className="px-3 pb-3 pt-3">
            <MarginColumns plant={s.plant} selected={selected} onSelect={setSelected} />
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-1">
              {STATUSES.map((st) => (
                <LegendItem key={st} swatch="box" color={STATUS_VAR[st]} label={st} />
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  )
}
