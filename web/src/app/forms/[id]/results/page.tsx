"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check, X } from "lucide-react";
import ExportPanel from "@/components/ExportPanel";
import NavSidebar from "@/components/NavSidebar";
import RecordPanel from "@/components/RecordPanel";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api, { errorText } from "@/lib/api";
import { STATUS } from "@/lib/study";

const MapView = dynamic(() => import("@/components/MapView"), { ssr: false });

interface Question {
  id: string; label: string; type: string; group: string; unit?: string; retired: boolean; personal: boolean; answered: number; total: number;
  stats?: { n: number; mean: number; median: number; sd: number | null; min: number; max: number };
  histogram?: { from: number; to: number; count: number }[];
  choices?: { value: string; label: string; count: number }[];
}
interface Results {
  form: { id: string; name: string; versions: number }; project: { id: string; name: string };
  total: number; counted: number; status: Record<string, number>; questions: Question[];
  places: { id: string; label: string; geometry: { type: string; coordinates: any }; status: string; flagged: boolean }[]; places_total: number;
  to_check: { id: string; collected_at: string; status: string; flags: { code: string; message: string }[] }[]; study_missing: string[];
}

const TABS = [["summary", "Summary"], ["map", "Map"], ["check", "To check"], ["export", "Export"]] as const;
const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : Math.abs(n) >= 100 ? n.toFixed(1) : +n.toPrecision(3)).toString();

function Bars({ q }: { q: Question }) {
  const most = Math.max(1, ...q.choices!.map((c) => c.count));
  return (
    <ul className="mt-3 space-y-2">
      {q.choices!.map((c) => (
        <li key={c.value} className="text-sm">
          <div className="flex justify-between gap-3"><span className="text-gray-800">{c.label}</span><span className="flex-shrink-0 tabular-nums text-gray-600">{c.count} <span className="text-gray-500">({q.answered ? Math.round((c.count / q.answered) * 100) : 0}%)</span></span></div>
          <div className="mt-1 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-moss-500" style={{ width: `${(c.count / most) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

function Histogram({ q }: { q: Question }) {
  const h = q.histogram!, most = Math.max(...h.map((b) => b.count));
  return (
    <figure className="mt-3">
      <div className="flex h-24 items-end gap-[2px]" role="img" aria-label={`${q.label}: from ${num(q.stats!.min)} to ${num(q.stats!.max)}, median ${num(q.stats!.median)}`}>
        {h.map((b, i) => <div key={i} title={`${num(b.from)}${b.to !== b.from ? `–${num(b.to)}` : ""}: ${b.count}`} className="max-w-12 flex-1 rounded-t bg-moss-500 hover:bg-moss-600" style={{ height: b.count ? `max(3px, ${(b.count / most) * 100}%)` : 0 }} />)}
      </div>
      <figcaption className="mt-1 flex justify-between border-t border-gray-300 pt-1 text-xs tabular-nums text-gray-600"><span>{num(q.stats!.min)}</span><span>{num(q.stats!.max)}{q.unit ? ` ${q.unit}` : ""}</span></figcaption>
    </figure>
  );
}

function QuestionCard({ q }: { q: Question }) {
  const s = q.stats;
  return (
    <section className="card break-inside-avoid p-5">
      <h3 className="font-semibold leading-snug text-gray-900">{q.label}</h3>
      <p className="text-xs text-gray-600">{q.answered} of {q.total} answered{q.group && ` · ${q.group}`}{q.retired && " · no longer asked"}</p>
      {q.choices && q.answered > 0 && <Bars q={q} />}
      {s && <>
        <Histogram q={q} />
        <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
          {([["Median", s.median], ["Mean", s.mean], ["Std. dev.", s.sd]] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-gray-600">{k}</dt><dd className="font-semibold tabular-nums">{v === null ? "–" : num(v)}</dd></div>)}
        </dl>
      </>}
    </section>
  );
}

function ResultsInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const tab = useSearchParams().get("tab") ?? "summary";
  const { toast } = useToast();
  const [r, setR] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => api.get(`/forms/${id}/results`).then((x) => setR(x.data)).catch((e) => setError(errorText(e, "Couldn't load the results."))), [id]);
  useEffect(() => { load(); }, [load]);

  const shapes = useMemo(() => (r?.places ?? []).map((p) => ({
    geometry: p.geometry, title: p.label, color: p.flagged ? "#dd8207" : "#2f7d55", radius: p.flagged ? 9 : 6, onClick: () => setOpen(p.id),
  })), [r]);

  async function mark(ids: string[], status: string) {
    try {
      const { data } = await api.post("/submissions/review", { ids, status });
      const undo = async () => { for (const b of data.before) await api.post("/submissions/review", { ids: [b.id], status: b.status }); load(); };
      toast(status === "approved" ? "Approved." : "Rejected. It stays stored, but out of results.", "success", { label: "Undo", run: undo });
      load();
    } catch (e) { toast(errorText(e, "Couldn't save that."), "error"); }
  }

  if (!r) return <div className="qb-shell"><NavSidebar /><main className="qb-main">{error ? <p className="text-red-700">{error}</p> : <Spinner />}</main></div>;
  const drawn = r.questions.filter((q) => q.stats || q.choices), plain = r.questions.filter((q) => !q.stats && !q.choices);
  return (
    <div className="qb-shell">
      <NavSidebar />
      <main className="qb-main">
        <Link href={`/studies/${r.project.id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"><ArrowLeft size={15} /> {r.project.name}</Link>
        <h1 className="text-[28px] font-bold leading-tight text-gray-900">{r.form.name}</h1>
        <p className="mt-1 text-gray-600">
          {r.total} record{r.total === 1 ? "" : "s"}{r.total > 0 && <>: {Object.entries(r.status).filter(([, n]) => n).map(([k, n]) => `${n} ${STATUS[k]?.label.toLowerCase() ?? k}`).join(", ")}</>}
          {r.status.rejected > 0 && ". Rejected ones aren't counted below."}
        </p>
        <div role="tablist" className="mb-6 mt-5 flex gap-1 overflow-x-auto border-b border-gray-200">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => router.replace(`?tab=${k}`)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === k ? "border-brand-500 text-gray-900" : "border-transparent text-gray-600 hover:text-gray-900"}`}>
              {label}{k === "check" && r.to_check.length > 0 && <span className="ml-1.5 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800">{r.to_check.length}</span>}
            </button>
          ))}
        </div>

        {tab === "summary" && (r.counted === 0 ? <p className="card p-10 text-center text-gray-600">No records yet. They appear here when a phone syncs or someone answers on the web.</p> : <>
          <div className="gap-4 space-y-4 md:columns-2 2xl:columns-3">{drawn.map((q) => <QuestionCard key={q.id} q={q} />)}</div>
          {plain.length > 0 && <section className="card mt-4 p-5"><h3 className="font-semibold">Other questions</h3><ul className="mt-2 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">{plain.map((q) => <li key={q.id} className="flex justify-between gap-3 border-b border-gray-100 py-1"><span>{q.label}</span><span className="tabular-nums text-gray-600">{q.answered} of {q.total}</span></li>)}</ul></section>}
        </>)}

        {tab === "map" && (shapes.length ? <>
          <MapView shapes={shapes} className="h-[65vh]" />
          <p className="mt-2 flex flex-wrap gap-4 text-sm text-gray-700"><span><i className="mr-1.5 inline-block h-3 w-3 rounded-full bg-moss-500" />Record</span><span><i className="mr-1.5 inline-block h-4 w-4 rounded-full bg-[#dd8207] align-text-bottom" />Has something to check</span><span className="text-gray-500">Click one to open it.{r.places_total > r.places.length && ` Showing the first ${r.places.length} of ${r.places_total}.`}</span></p>
        </> : <p className="card p-10 text-center text-gray-600">No positions yet. Add a GPS question to see records on a map.</p>)}

        {tab === "check" && (r.to_check.length === 0 ? <p className="card p-10 text-center text-gray-600">Nothing stands out. Questbee looks for missing answers, values outside the limits, numbers far from the rest, repeated records, weak GPS and files that haven&apos;t arrived.</p> : (
          <ul className="card divide-y divide-gray-100">
            {r.to_check.map((c) => (
              <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(c.id)}>
                  <span className="text-sm text-gray-600">{new Date(c.collected_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                  {c.flags.map((f, i) => <span key={i} className="block font-medium text-gray-900">{f.message}</span>)}
                </button>
                <div className="flex flex-shrink-0 gap-2">
                  <button className="btn-ghost" onClick={() => setOpen(c.id)}>Open</button>
                  <button className="btn-ghost" onClick={() => mark([c.id], "approved")}><Check size={14} /> It&apos;s right</button>
                  <button className="btn-ghost" onClick={() => mark([c.id], "rejected")}><X size={14} /> Reject</button>
                </div>
              </li>
            ))}
          </ul>
        ))}

        {tab === "export" && <>
          {r.study_missing.length > 0 && <p className="mb-5 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900">The package will be easier to publish and cite once the study has {r.study_missing.map((m) => ({ title: "a title", summary: "a summary", authors: "authors", licence: "a licence" }[m])).join(", ").replace(/, ([^,]*)$/, " and $1")}. <Link className="font-semibold underline" href={`/studies/${r.project.id}`}>Describe the study</Link></p>}
          <ExportPanel formId={id} />
        </>}
      </main>
      {open && <RecordPanel id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

export default function ResultsPage() {
  return <Suspense><ResultsInner /></Suspense>;
}
