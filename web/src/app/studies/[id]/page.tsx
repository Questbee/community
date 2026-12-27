"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BarChart3, ExternalLink, Plus, Share2, Trash2 } from "lucide-react";
import NavSidebar from "@/components/NavSidebar";
import ShareForm, { PublicSettings } from "@/components/ShareForm";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api, { errorText } from "@/lib/api";
import { LICENCES } from "@/lib/study";

interface Author { name: string; affiliation: string; orcid: string }
interface Study {
  title: string; summary: string; methods: string; authors: Author[]; keywords: string[]; ethics: string; funding: string;
  licence: string; doi: string; contact: string; show_map: boolean;
}
interface FormRow { id: string; name: string; is_published: boolean; count: number; public_token: string | null; public: PublicSettings }

const box = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-[15px] font-normal text-gray-900";

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return <label className="block text-sm font-semibold text-gray-800">{label}{help && <span className="block font-normal text-gray-600">{help}</span>}{children}</label>;
}

export default function StudyPage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [forms, setForms] = useState<FormRow[]>([]);
  const [study, setStudy] = useState<Study | null>(null);
  const [keywords, setKeywords] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<"saved" | "saving" | "error">("saved");
  const [problem, setProblem] = useState("");
  const [sharing, setSharing] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    api.get(`/projects/${id}/study`).then(({ data }) => {
      setName(data.name); setSlug(data.public_slug); setForms(data.forms); setKeywords(data.study.keywords.join(", ")); setStudy(data.study);
    }).catch((e) => setError(errorText(e, "Couldn't open this study.")));
  }, [id]);

  const save = useCallback(async (s: Study) => {
    setSaved("saving");
    try { await api.put(`/projects/${id}/study`, { ...s, authors: s.authors.filter((a) => a.name.trim()) }); setSaved("saved"); setProblem(""); }
    catch (e) { setSaved("error"); setProblem(errorText(e, "Couldn't save.")); }
  }, [id]);

  useEffect(() => {
    if (!study) return;
    if (first.current) { first.current = false; return; }
    setSaved("saving");
    const t = setTimeout(() => save(study), 900);
    return () => clearTimeout(t);
  }, [study, save]);

  if (!study) return <div className="qb-shell"><NavSidebar /><main className="qb-main">{error ? <p className="text-red-700">{error}</p> : <Spinner />}</main></div>;
  const set = (patch: Partial<Study>) => setStudy({ ...study, ...patch });
  const author = (i: number, patch: Partial<Author>) => set({ authors: study.authors.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  async function togglePage() {
    try {
      const { data } = await api.put(`/projects/${id}/public-page`, { on: !slug });
      setSlug(data.public_slug);
      toast(data.public_slug ? "The study's page is public." : "The page is offline.");
    } catch (e) { toast(errorText(e, "Couldn't change that."), "error"); }
  }

  return (
    <div className="qb-shell">
      <NavSidebar />
      <main className="qb-main">
        <Link href="/studies" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"><ArrowLeft size={15} /> Studies</Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[28px] font-bold text-gray-900">{study.title || name}</h1>
          <p aria-live="polite" className={`text-sm ${saved === "error" ? "font-semibold text-red-700" : "text-gray-500"}`}>{saved === "saving" ? "Saving…" : saved === "saved" ? "All changes saved" : `Not saved: ${problem}`}</p>
        </div>

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="card space-y-5 p-6">
            <Field label="Title" help="As it would appear on the paper or dataset."><input className={box} value={study.title} placeholder={name} onChange={(e) => set({ title: e.target.value })} /></Field>
            <Field label="Summary" help="What you're studying and why, for anyone."><textarea rows={4} className={box} value={study.summary} onChange={(e) => set({ summary: e.target.value })} /></Field>
            <fieldset>
              <legend className="text-sm font-semibold text-gray-800">Authors</legend>
              {study.authors.map((a, i) => (
                <div key={i} className="mt-2 grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1fr_12rem_auto]">
                  <input aria-label="Name" placeholder="Name" className={`${box} mt-0`} value={a.name} onChange={(e) => author(i, { name: e.target.value })} />
                  <input aria-label="Institution" placeholder="Institution" className={`${box} col-start-1 mt-0 sm:col-start-auto`} value={a.affiliation} onChange={(e) => author(i, { affiliation: e.target.value })} />
                  <input aria-label="ORCID" placeholder="ORCID (optional)" className={`${box} col-start-1 mt-0 font-mono text-sm sm:col-start-auto`} value={a.orcid} onChange={(e) => author(i, { orcid: e.target.value })} />
                  <button aria-label={`Remove ${a.name || "author"}`} className="col-start-2 row-start-1 rounded-lg p-2 text-gray-500 hover:text-red-600 sm:col-start-auto sm:row-start-auto" onClick={() => set({ authors: study.authors.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
                </div>
              ))}
              <button className="btn-ghost mt-2" onClick={() => set({ authors: [...study.authors, { name: "", affiliation: "", orcid: "" }] })}><Plus size={14} /> Add an author</button>
            </fieldset>
            <Field label="Methods" help="How places and people are chosen, and how records are taken. It goes into the data package, so future readers understand it."><textarea rows={6} className={box} value={study.methods} onChange={(e) => set({ methods: e.target.value })} /></Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Ethics approval"><input className={box} value={study.ethics} placeholder="Committee and number" onChange={(e) => set({ ethics: e.target.value })} /></Field>
              <Field label="Funding"><input className={box} value={study.funding} placeholder="Funder and grant number" onChange={(e) => set({ funding: e.target.value })} /></Field>
              <Field label="Contact"><input className={box} value={study.contact} placeholder="Email for questions" onChange={(e) => set({ contact: e.target.value })} /></Field>
              <Field label="Dataset DOI"><input className={`${box} font-mono text-sm`} value={study.doi} placeholder="Once it's published" onChange={(e) => set({ doi: e.target.value })} /></Field>
            </div>
            <Field label="Keywords"><input className={box} value={keywords} placeholder="Separated by commas" onChange={(e) => { setKeywords(e.target.value); set({ keywords: e.target.value.split(",").map((k) => k.trim()).filter(Boolean) }); }} /></Field>
            <Field label="Data licence" help={LICENCES.find((l) => l.id === study.licence)?.what ?? "What others may do with the data once you share it."}>
              <select className={box} value={study.licence} onChange={(e) => set({ licence: e.target.value })}><option value="">Not decided</option>{LICENCES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            </Field>
          </div>

          <div className="space-y-6">
            <section className="card p-6">
              <h2 className="text-lg font-bold">Public page</h2>
              <p className="mt-1 text-sm text-gray-600">Shows the summary, authors, number of records and the forms people can answer. Never the answers themselves.</p>
              {slug && <a className="mt-3 flex items-center gap-1.5 break-all font-mono text-sm font-semibold text-moss-700 underline" href={`/s/${slug}`} target="_blank" rel="noreferrer">/s/{slug} <ExternalLink size={13} className="flex-shrink-0" /></a>}
              <label className="mt-3 flex items-start gap-2.5 text-sm text-gray-800"><input type="checkbox" className="mt-0.5 accent-moss-600" checked={study.show_map} onChange={(e) => set({ show_map: e.target.checked })} /><span>Show a map, with positions rounded to about 11 km. Questions marked personal are never on it.</span></label>
              <button className={`${slug ? "btn-ghost" : "btn-primary"} mt-4`} onClick={togglePage}>{slug ? "Take the page offline" : "Publish the page"}</button>
            </section>
            <section className="card p-6">
              <h2 className="text-lg font-bold">Forms</h2>
              {forms.length === 0 && <p className="mt-1 text-sm text-gray-600">None yet. <Link className="font-semibold text-moss-700 underline" href={`/forms?project_id=${id}`}>Create one</Link>.</p>}
              <ul className="mt-2 divide-y divide-gray-100">
                {forms.map((f) => (
                  <li key={f.id} className="py-3">
                    <div className="flex items-center justify-between gap-2"><span className="font-semibold text-gray-900">{f.name}</span><span className="num text-gray-700">{f.count}</span></div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Link className="btn-ghost" href={`/forms/${f.id}/results`}><BarChart3 size={14} /> Results</Link>
                      <button className="btn-ghost" aria-expanded={sharing === f.id} onClick={() => setSharing(sharing === f.id ? null : f.id)}><Share2 size={14} /> {f.public.open ? "Public link open" : "Public link"}</button>
                    </div>
                    {sharing === f.id && <div className="mt-4"><ShareForm form={f} onChange={(public_token, p) => setForms(forms.map((x) => (x.id === f.id ? { ...x, public_token, public: p } : x)))} /></div>}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
