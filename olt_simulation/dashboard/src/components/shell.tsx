import type { ReactNode } from "react"
import { AlertTriangle, CircleCheck, CircleSlash, Gauge } from "lucide-react"
import { SCHEMES, SCHEME_STYLE, STATUS_VAR, type OnuStatus, type SchemeName } from "@/lib/data"
import { Marker } from "./charts/core"
import { cn } from "@/lib/utils"

export function Panel({
  title,
  sub,
  actions,
  children,
  className,
}: {
  title: string
  sub?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn("panel min-w-0", className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-0 pt-3.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-6">{title}</h2>
          {sub && <p className="text-[12px] text-muted-foreground">{sub}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  )
}

/** Segmented control built on native radio inputs (keyboard + screen reader for free). */
export function Segmented<T extends string | number>({
  name,
  label,
  value,
  options,
  onChange,
  render,
}: {
  name: string
  label: string
  value: T
  options: readonly T[]
  onChange: (v: T) => void
  render?: (v: T) => ReactNode
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="inline-flex max-w-full flex-wrap rounded-md border bg-muted p-0.5">
        {options.map((o) => {
          const id = `${name}-${String(o).replace(/\W+/g, "")}`
          const on = o === value
          return (
            <label
              key={String(o)}
              htmlFor={id}
              className={cn(
                "relative flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-[4px] px-2.5 text-[13px] transition-colors duration-150",
                on ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(10,20,40,0.12)]" : "text-muted-foreground hover:text-foreground",
                "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
              )}
            >
              <input id={id} type="radio" name={name} className="sr-only" checked={on} onChange={() => onChange(o)} />
              {render ? render(o) : String(o)}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export function SchemePicker({ value, onChange }: { value: SchemeName; onChange: (v: SchemeName) => void }) {
  return (
    <Segmented
      name="scheme"
      label="DBA scheme"
      value={value}
      options={SCHEMES}
      onChange={onChange}
      render={(s) => (
        <>
          <svg width={10} height={10} aria-hidden>
            <Marker shape={SCHEME_STYLE[s].marker} x={5} y={5} size={8} fill={SCHEME_STYLE[s].color} ring="transparent" />
          </svg>
          {SCHEME_STYLE[s].short}
        </>
      )}
    />
  )
}

const STATUS_ICON = { OK: CircleCheck, "Low margin": Gauge, Degraded: AlertTriangle, LOS: CircleSlash }

export function StatusBadge({ status }: { status: OnuStatus }) {
  const Icon = STATUS_ICON[status]
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium"
      style={{ borderColor: STATUS_VAR[status], color: "hsl(var(--foreground))", background: `color-mix(in oklab, ${STATUS_VAR[status]} 14%, transparent)` }}
    >
      <Icon className="size-3.5" style={{ color: STATUS_VAR[status] }} aria-hidden />
      {status}
    </span>
  )
}

export function SchemeKey({ scheme, bold }: { scheme: SchemeName; bold?: boolean }) {
  const st = SCHEME_STYLE[scheme]
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", bold && "font-semibold")}>
      <svg width={22} height={12} aria-hidden className="shrink-0">
        <line x1={1} x2={21} y1={6} y2={6} stroke={st.color} strokeWidth={2} strokeDasharray={st.dash} />
        <Marker shape={st.marker} x={11} y={6} size={8} fill={st.color} />
      </svg>
      {scheme}
    </span>
  )
}
