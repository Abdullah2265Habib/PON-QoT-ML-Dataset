import type { ReactNode } from "react"
import { SchemeKey } from "@/components/shell"
import { CLASSES, CLASS_LABEL, type Scenario } from "@/lib/data"

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
      <span className="num mt-0.5 flex size-7 items-center justify-center rounded-full border text-[12px] text-muted-foreground">{n}</span>
      <div>
        <h3 className="text-[14px] font-semibold">{title}</h3>
        <div className="mt-1 text-[14px] leading-relaxed text-foreground/85">{children}</div>
      </div>
    </li>
  )
}

export function MethodView({ s }: { s: Scenario }) {
  const c = s.config
  return (
    <article className="panel max-w-[78ch] px-5 py-5 sm:px-8 sm:py-7">
      <h2 className="cond text-[22px] font-semibold">How the simulation works</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-foreground/85">
        Upstream GPON with one OLT and a 1:{c.nOnus} splitter. Each DBA cycle runs report → grant → transmit, and the OLT's bandwidth allocator can use a traffic
        classifier trained on the paper's synthetic PON dataset. Traffic comes from the dataset's test split only, so the classifier never saw these flows.
      </p>

      <ol className="mt-6 grid gap-5">
        <Step n={1} title="Optical layer">
          Each ONU gets a random fibre length (1 to 20 km). Received power is launch power minus fibre, splitter and connector losses, minus any injected fault (
          <span className="num">+{Array.isArray(c.faultExtraDb) ? c.faultExtraDb.join(", ") : c.faultExtraDb} dB</span> on faulty ONUs in this scenario). The Q-factor gives BER and then a per-packet error rate, with no FEC. An ONU whose
          margin is below <span className="num">−4 dB</span> is in loss of signal and cannot transmit.
        </Step>
        <Step n={2} title="Traffic">
          Flows are drawn from the test split until the offered load reaches the target. Each keeps its packet size, packet rate and bit rate, and gets
          class-specific ON/OFF burstiness: video segments, web page loads, steady gaming, periodic IoT.
        </Step>
        <Step n={3} title="Classification at the OLT">
          The paper's Random Forest (120 trees, depth 6) classifies each flow from features the OLT measures on the bursty traffic it receives, first after{" "}
          <span className="num">{c.warmupMs} ms</span> and again every <span className="num">{c.warmupMs} ms</span>. Until the first decision a flow rides the
          best-effort queue.
        </Step>
        <Step n={4} title={`Bandwidth allocation, every ${c.cycleMs} ms`}>
          ONUs report backlog per class (per T-CONT); the OLT grants upstream bytes from <span className="num">{c.usableMbps} Mbps</span> usable capacity.
          <ul className="mt-2 grid gap-2">
            <li className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)]">
              <SchemeKey scheme="Static TDMA" />
              <span>Equal fixed slot per ONU. Unused slots are wasted.</span>
            </li>
            <li className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)]">
              <SchemeKey scheme="IPACT (class-blind)" />
              <span>Limited service plus excess redistribution. No idle capacity, but no QoS.</span>
            </li>
            <li className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)]">
              <SchemeKey scheme="ML-QoS DBA" bold />
              <span>Minimum guarantee per class, then strict priority gaming → video → web → IoT, using the predicted class.</span>
            </li>
            <li className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)]">
              <SchemeKey scheme="Oracle-QoS DBA" />
              <span>The same policy with the true class: the upper bound for a perfect classifier.</span>
            </li>
          </ul>
        </Step>
        <Step n={5} title="Metrics">
          Per-byte queueing plus propagation delay (FIFO per flow), jitter, and loss from buffer overflow and bit errors. A flow meets its SLA when its p95 delay is
          within target ({CLASSES.map((k) => `${CLASS_LABEL[k]} ${c.slaP95Ms[k]} ms`).join(", ")}) and loss is at most{" "}
          <span className="num">{(c.slaMaxLoss * 100).toFixed(0)}%</span>.
        </Step>
      </ol>

      <h2 className="cond mt-8 text-[18px] font-semibold">Reading the results</h2>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-[14px] leading-relaxed text-foreground/85">
        <li>Below saturation, every work-conserving scheme (IPACT, ML-QoS, Oracle) meets almost every SLA. Static TDMA fails because bursty ONUs cannot borrow idle slots.</li>
        <li>Near and above full load, the class-aware schemes protect gaming and video. The gap between ML-QoS and Oracle-QoS is the cost of classification errors.</li>
      </ul>

      <h2 className="cond mt-8 text-[18px] font-semibold">Assumptions and limits</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-foreground/85">
        Fluid, cycle-level model, not packet-by-packet. One OLT and one splitter, upstream only, no FEC, no TCP feedback. The traffic is synthetic, as is the dataset.
        Treat this as a teaching and demonstration model, not a validated GPON implementation.
      </p>

      <h2 className="cond mt-8 text-[18px] font-semibold">About this page</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-foreground/85">
        Every number here comes from precomputed runs of the Python simulator (seed <span className="num">{c.seed}</span>, {c.nOnus} ONUs,{" "}
        <span className="num">{c.durationS} s</span> simulated). To change other parameters, run the interactive Streamlit app or regenerate this data:
      </p>
      <pre className="num mt-3 overflow-x-auto rounded-md bg-muted px-4 py-3 text-[12.5px] leading-relaxed">
        {`cd olt_simulation
streamlit run app.py          # live simulator, any parameters
python export_web_data.py     # rebuild this dashboard's data`}
      </pre>
    </article>
  )
}
