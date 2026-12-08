import { useEffect, useState } from "react"

export const CLASSES = ["gaming", "video", "web", "iot"] as const
export type ClassName = (typeof CLASSES)[number]

export const CLASS_LABEL: Record<ClassName, string> = {
  gaming: "Gaming",
  video: "Video",
  web: "Web",
  iot: "IoT",
}

export const CLASS_VAR: Record<ClassName, string> = {
  gaming: "var(--c-gaming)",
  video: "var(--c-video)",
  web: "var(--c-web)",
  iot: "var(--c-iot)",
}

export type OnuStatus = "OK" | "Low margin" | "Degraded" | "LOS"

export const STATUS_VAR: Record<OnuStatus, string> = {
  OK: "var(--st-ok)",
  "Low margin": "var(--st-low)",
  Degraded: "var(--st-degraded)",
  LOS: "var(--st-los)",
}

export const SCHEMES = [
  "Static TDMA",
  "IPACT (class-blind)",
  "ML-QoS DBA",
  "Oracle-QoS DBA",
] as const
export type SchemeName = (typeof SCHEMES)[number]

export type SchemeStyle = {
  short: string
  color: string
  dash?: string
  marker: "circle" | "square" | "diamond" | "triangle"
}

export const SCHEME_STYLE: Record<SchemeName, SchemeStyle> = {
  "Static TDMA": { short: "Static", color: "var(--s-static)", dash: "3 3", marker: "square" },
  "IPACT (class-blind)": { short: "IPACT", color: "var(--s-ipact)", dash: "6 3", marker: "diamond" },
  "ML-QoS DBA": { short: "ML-QoS", color: "var(--s-ml)", marker: "circle" },
  "Oracle-QoS DBA": { short: "Oracle", color: "var(--s-oracle)", dash: "2 2", marker: "triangle" },
}

export const MODELS = ["KNN", "Random Forest", "SVM"] as const
export type ModelName = (typeof MODELS)[number]

export type PlantRow = {
  onu: number
  fiber_km: number
  fault_db: number
  link_loss_db: number
  rx_power_dbm: number
  margin_db: number
  ber: number
  prop_delay_ms: number
  status: OnuStatus
  mix: number[]
}

export type PerClassRow = {
  class: ClassName
  flows: number
  offered_mbps: number
  throughput_mbps: number
  mean_delay_ms: number
  p95_delay_ms: number
  p99_delay_ms: number
  jitter_ms: number
  loss_pct: number
  sla_target_ms: number
  sla_ok_pct: number
}

export type PerFlowRow = {
  flow: number
  onu: number
  class: ClassName
  pred: ClassName
  rate_mbps: number
  p95_delay_ms: number | null
  loss: number
  sla_ok: boolean
}

export type SchemeSummary = {
  utilization_pct: number
  throughput_mbps: number
  offered_mbps: number
  mean_delay_ms: number
  gaming_p95_ms: number
  sla_ok_pct: number
  loss_pct: number
}

export type SchemeData = {
  summary: SchemeSummary
  perClass: PerClassRow[]
  cdf: Record<ClassName, [number, number][]>
  throughput: number[][]
  frames: {
    queueKb: number[][][]
    grantMbps: number[][]
  }
  perFlow: PerFlowRow[]
}

export type Scenario = {
  id: string
  load: number
  faults: string
  config: {
    nOnus: number
    durationS: number
    cycleMs: number
    usableMbps: number
    bufferKb: number
    warmupMs: number
    txPowerDbm: number
    fiberLossDbPerKm: number
    splitterDb: number
    connectorDb: number
    rxSensitivityDbm: number
    faultExtraDb: number
    slaP95Ms: Record<ClassName, number>
    slaMaxLoss: number
    seed: number
  }
  flows: number
  plant: PlantRow[]
  classifier: {
    accuracy: number
    offline: number
    confusion: number[][]
    history: { time_ms: number; accuracy: number }[]
  }
  frameTimesMs: number[]
  throughputStepMs: number
  schemes: Record<SchemeName, SchemeData>
}

export type FaultPreset = { key: string; label: string }

export type SweepRow = {
  faults: string
  load: number
  scheme: SchemeName
  utilization_pct: number
  throughput_mbps: number
  offered_mbps: number
  mean_delay_ms: number
  gaming_p95_ms: number
  sla_ok_pct: number
  loss_pct: number
  sla_gaming: number
  sla_video: number
  sla_web: number
  sla_iot: number
}

export type Index = {
  classes: ClassName[]
  schemes: SchemeName[]
  loads: number[]
  faults: FaultPreset[]
  ids: string[]
  sweep: SweepRow[]
}

export type ModelResult = {
  learningCurve: {
    sizes: number[]
    trainMean: number[]
    trainStd: number[]
    valMean: number[]
    valStd: number[]
  }
  trainAccuracy: number
  testAccuracy: number
  trainF1: number
  testF1: number
  confusion: number[][]
  perClass: Record<ClassName, { precision: number; recall: number; "f1-score": number }>
}

export type MlData = {
  classes: ClassName[]
  trainSize: number
  testSize: number
  models: Record<ModelName, ModelResult>
}

export const fmt = {
  mbps: (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "–" : v.toFixed(0)),
  ms: (v: number | null | undefined) => {
    if (v == null || !Number.isFinite(v)) return "–"
    return v < 10 ? v.toFixed(2) : v.toFixed(1)
  },
  pct: (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(d)}%`),
  db: (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`),
  ber: (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "–" : v === 0 ? "0" : v.toExponential(1)),
}

export function scenarioId(load: number, faults: string) {
  return `L${load.toFixed(2)}-F${faults}`
}

const jsonCache = new Map<string, Promise<unknown>>()

function loadJson<T>(url: string): Promise<T> {
  const existing = jsonCache.get(url)
  if (existing) return existing as Promise<T>
  const p = fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} (${url})`)
    return (await res.json()) as T
  })
  jsonCache.set(url, p)
  p.catch(() => jsonCache.delete(url))
  return p
}

export function prefetch(url: string) {
  void loadJson(url).catch(() => {})
}

export function useJson<T>(url: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    loadJson<T>(url)
      .then((d) => {
        if (!alive) return
        setData(d)
        setLoading(false)
      })
      .catch((e: unknown) => {
        if (!alive) return
        setError(e instanceof Error ? e.message : String(e))
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [url])

  return { data, error, loading }
}
