import { useEffect, useState, type ReactNode } from "react"
import { BookOpen, BrainCircuit, ChartNoAxesCombined, ChartScatter, ChartSpline, Monitor, Moon, Network, Sun, TrendingUp } from "lucide-react"
import { Segmented } from "@/components/shell"
import { NetworkView } from "@/views/NetworkView"
import { ResultsView } from "@/views/ResultsView"
import { ClassifierView } from "@/views/ClassifierView"
import { SweepView } from "@/views/SweepView"
import { MethodView } from "@/views/MethodView"
import { ModelsView } from "@/views/ModelsView"
import { ClustersView, type ClusterData } from "@/views/ClustersView"
import { fmt, prefetch, scenarioId, useJson, type FaultPreset, type Index, type MlData, type Scenario, type SchemeName } from "@/lib/data"
import { cn } from "@/lib/utils"

const VIEWS = [
  { id: "network", label: "Network", icon: Network },
  { id: "results", label: "Results", icon: ChartNoAxesCombined },
  { id: "classifier", label: "Classifier", icon: BrainCircuit },
  { id: "clusters", label: "Traffic clusters", icon: ChartScatter },
  { id: "models", label: "Training curves", icon: ChartSpline },
  { id: "sweep", label: "Load sweep", icon: TrendingUp },
  { id: "method", label: "Method", icon: BookOpen },
] as const
type ViewId = (typeof VIEWS)[number]["id"]

const readHash = (): ViewId => {
  const h = location.hash.replace("#", "")
  return (VIEWS.find((v) => v.id === h)?.id ?? "network") as ViewId
}

type Theme = "system" | "light" | "dark"
function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem("pon-theme") as Theme) || "system"
    } catch {
      return "system"
    }
  })
  useEffect(() => {
    const root = document.documentElement
    if (theme === "system") root.removeAttribute("data-theme")
    else root.setAttribute("data-theme", theme)
    try {
      localStorage.setItem("pon-theme", theme)
    } catch {
      /* storage blocked: theme still applies for this visit */
    }
  }, [theme])
  return [theme, setTheme] as const
}

function Mark() {
  // Splitter glyph: one feeder fanning to four drops.
  return (
    <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden className="shrink-0">
      <rect width={28} height={28} rx={6} fill="hsl(var(--primary))" />
      <path d="M5 14H11M11 14C15 14 15 7 21 7M11 14C15 14 15 11.5 21 11.5M11 14C15 14 15 16.5 21 16.5M11 14C15 14 15 21 21 21" stroke="#fff" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <circle cx={11} cy={14} r={1.8} fill="#fff" />
    </svg>
  )
}

function Stat({ label, value, sub, tone, wide }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" | "bad"; wide?: boolean }) {
  return (
    <div className={cn("min-w-0 px-4 py-3", wide && "col-span-2 lg:col-span-1")}>
      <div className="label truncate">{label}</div>
      <div className={cn("cond num mt-0.5 text-[22px] font-semibold leading-7", tone === "bad" && "text-[var(--st-los)]")}>{value}</div>
      {sub && <div className="truncate text-[12px] text-muted-foreground">{sub}</div>}
    </div>
  )
}

export default function App() {
  const [view, setView] = useState<ViewId>(readHash)
  const [theme, setTheme] = useTheme()
  const [load, setLoad] = useState(1.0)
  const [faults, setFaults] = useState("0")
  const [scheme, setScheme] = useState<SchemeName>("ML-QoS DBA")

  useEffect(() => {
    const on = () => setView(readHash())
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  useEffect(() => {
    const cur = VIEWS.find((v) => v.id === view)
    document.title = `${cur?.label ?? "Network"} · PON ML-DBA Simulator`
  }, [view])

  const index = useJson<Index>("data/index.json")
  const mlRes = useJson<MlData>("data/ml.json")
  const clRes = useJson<ClusterData>("data/clusters.json")
  const scen = useJson<Scenario>(`data/scenario_${scenarioId(load, faults)}.json`)

  // Warm the cache with the neighbouring scenarios once the first one is in.
  useEffect(() => {
    if (!index.data || !scen.data) return
    const t = window.setTimeout(() => index.data!.ids.forEach((id) => prefetch(`data/scenario_${id}.json`)), 1200)
    return () => window.clearTimeout(t)
  }, [index.data, scen.data])

  const presets: FaultPreset[] = index.data?.faults ?? [{ key: "0", label: "None" }, { key: "3", label: "3 ONUs" }]
  const s = scen.data
  const ml = s?.schemes["ML-QoS DBA"].summary
  const or = s?.schemes["Oracle-QoS DBA"].summary
  const los = s?.plant.filter((p) => p.status === "LOS").length ?? 0
  const degraded = s?.plant.filter((p) => p.status === "Degraded" || p.status === "Low margin").length ?? 0
  const offered = s?.schemes["Static TDMA"].summary.offered_mbps ?? 0
  const accDelta = s ? s.classifier.accuracy - s.classifier.offline : 0

  const nextTheme: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" }
  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {/* Rail */}
      <nav
        aria-label="Views"
        className="z-10 flex shrink-0 flex-col bg-[var(--rail)] text-[var(--rail-fg)] lg:h-full lg:w-[212px]"
        style={{ paddingLeft: "max(0px, env(safe-area-inset-left, 0px))" }}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 lg:py-5">
          <Mark />
          <div className="min-w-0 leading-tight">
            <div className="cond text-[16px] font-semibold tracking-[0.005em]">PON ML-DBA</div>
            <div className="text-[11.5px] text-[var(--rail-muted)]">OLT bandwidth simulator</div>
          </div>
          <button
            type="button"
            onClick={() => setTheme(nextTheme[theme])}
            className="ml-auto flex size-9 items-center justify-center rounded-md text-[var(--rail-muted)] transition-colors hover:bg-[var(--rail-active)] hover:text-[var(--rail-fg)] lg:hidden"
            aria-label={`Theme: ${theme}. Switch to ${nextTheme[theme]}`}
          >
            <ThemeIcon className="size-4" />
          </button>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
          {VIEWS.map((v) => {
            const on = v.id === view
            const Icon = v.icon
            return (
              <li key={v.id} className="shrink-0">
                <a
                  href={`#${v.id}`}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-md px-3 text-[13.5px] no-underline transition-colors duration-150",
                    on ? "bg-[var(--rail-active)] font-medium text-[var(--rail-fg)]" : "text-[var(--rail-muted)] hover:bg-[var(--rail-active)] hover:text-[var(--rail-fg)]",
                  )}
                >
                  <Icon className={cn("size-4", on && "text-[hsl(338_100%_71%)]")} aria-hidden />
                  {v.label}
                </a>
              </li>
            )
          })}
        </ul>
        <div className="mt-auto hidden px-4 pb-5 text-[11.5px] leading-relaxed text-[var(--rail-muted)] lg:block">
          <button
            type="button"
            onClick={() => setTheme(nextTheme[theme])}
            className="mb-4 flex h-8 items-center gap-2 rounded-md px-2 -ml-2 text-[12.5px] transition-colors hover:bg-[var(--rail-active)] hover:text-[var(--rail-fg)]"
            aria-label={`Theme: ${theme}. Switch to ${nextTheme[theme]}`}
          >
            <ThemeIcon className="size-4" />
            Theme: {theme[0].toUpperCase() + theme.slice(1)}
          </button>
          GPON upstream · <span className="num">1.244 Gbps</span>
          <br />
          Random Forest from the PON QoT dataset paper
        </div>
      </nav>

      {/* Work area */}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1480px]" style={{ paddingLeft: "max(16px, env(safe-area-inset-left, 0px))", paddingRight: "max(16px, env(safe-area-inset-right, 0px))", paddingBlock: 16 }}>
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-4">
            <div className="min-w-0">
              <h1 className="cond text-[24px] font-semibold leading-8">{VIEWS.find((v) => v.id === view)?.label}</h1>
              <p className="text-[13px] text-muted-foreground">
                32 ONUs behind one splitter, 5 s of upstream traffic, four bandwidth allocators side by side.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <div className="label mb-1">Offered load</div>
                <Segmented name="load" label="Offered load" value={load} options={index.data?.loads ?? [0.8, 0.9, 1.0, 1.1]} onChange={setLoad} render={(v) => <span className="num">{v.toFixed(1)}×</span>} />
              </div>
              <div>
                <div className="label mb-1">Fibre faults</div>
                <Segmented name="faults" label="Fibre faults" value={faults} options={presets.map((p) => p.key)} onChange={setFaults} render={(k) => presets.find((p) => p.key === k)?.label ?? k} />
              </div>
            </div>
          </header>

          {/* Status strip */}
          <section aria-label="Scenario summary" className="panel mb-4 grid grid-cols-2 divide-x divide-y lg:grid-cols-5 lg:divide-y-0 [&>*]:border-border">
            {s && ml && or ? (
              <>
                <Stat label="Offered / usable" value={`${fmt.mbps(offered)} / ${fmt.mbps(s.config.usableMbps)}`} sub={`Mbps · ${s.flows} flows`} />
                <Stat
                  label="OLT classifier accuracy"
                  value={`${(s.classifier.accuracy * 100).toFixed(1)}%`}
                  sub={
                    <>
                      <span className="num">{(accDelta * 100).toFixed(1)}</span> pts vs offline <span className="num">{(s.classifier.offline * 100).toFixed(1)}%</span>
                    </>
                  }
                />
                <Stat label="ML-QoS SLA met" value={`${ml.sla_ok_pct.toFixed(1)}%`} sub={<>Oracle bound <span className="num">{or.sla_ok_pct.toFixed(1)}%</span></>} />
                <Stat label="ML-QoS gaming p95" value={`${fmt.ms(ml.gaming_p95_ms)} ms`} sub={`target ${s.config.slaP95Ms.gaming} ms`} tone={ml.gaming_p95_ms > s.config.slaP95Ms.gaming ? "bad" : undefined} />
                <Stat wide label="ONUs in LOS" value={los} sub={degraded ? `${degraded} more with low or negative margin` : "all links have margin"} tone={los ? "bad" : undefined} />
              </>
            ) : (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="px-4 py-3">
                  <div className="h-3 w-24 animate-pulse rounded bg-muted" />
                  <div className="mt-2 h-6 w-20 animate-pulse rounded bg-muted" />
                </div>
              ))
            )}
          </section>

          {scen.error || index.error ? (
            <div role="alert" className="panel px-5 py-6 text-[14px]">
              <div className="font-semibold">The simulation data did not load.</div>
              <p className="mt-1 text-muted-foreground">
                {scen.error ?? index.error}. The JSON files in <code className="num">data/</code> must sit next to this page. Run <code className="num">python export_web_data.py</code> in{" "}
                <code className="num">olt_simulation/</code> to create them.
              </p>
            </div>
          ) : !s ? (
            <div className="panel h-[520px] animate-pulse" aria-busy="true" aria-label="Loading scenario" />
          ) : (
            <div className={cn("transition-opacity duration-150", scen.loading && "opacity-60")}>
              {view === "network" && <NetworkView s={s} scheme={scheme} setScheme={setScheme} faults={faults} setFaults={setFaults} />}
              {view === "results" && <ResultsView s={s} scheme={scheme} setScheme={setScheme} />}
              {view === "classifier" && <ClassifierView s={s} models={mlRes.data} />}
              {view === "sweep" && index.data && <SweepView sweep={index.data.sweep} faults={faults} faultLabel={presets.find((p) => p.key === faults)?.label ?? faults} load={load} />}
              {view === "models" && <ModelsView ml={mlRes.data} error={mlRes.error} />}
              {view === "clusters" && <ClustersView data={clRes.data} error={clRes.error} />}
              {view === "method" && <MethodView s={s} />}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
