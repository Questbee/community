"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import axios from "axios";
import { ArrowRight } from "lucide-react";
import Spinner from "@/components/Spinner";
import { errorText, resolveApiUrl } from "@/lib/api";
import { LICENCES } from "@/lib/study";

const MapView = dynamic(() => import("@/components/MapView"), { ssr: false });

interface Study {
  title: string; summary: string; methods: string; authors: { name: string; affiliation: string; orcid: string }[]; keywords: string[];
  ethics: string; funding: string; licence: string; doi: string; contact: string; records: number; last_record: string | null; active_days: number;
  map: { lat: number; lon: number; count: number }[]; forms: { name: string; token: string }[];
}

/** A study's public page: what it is, who runs it, how far it is, how to take part. */
export default function StudyPage() {
  const { slug } = useParams<{ slug: string }>();
  const [s, setS] = useState<Study | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { axios.get(`${resolveApiUrl()}/public/studies/${slug}`).then((r) => setS(r.data)).catch((e) => setError(errorText(e, "This page couldn't be opened."))); }, [slug]);
  const shapes = useMemo(() => (s?.map ?? []).map((m) => ({
    geometry: { type: "Point", coordinates: [m.lon, m.lat] }, radius: Math.min(5 + Math.sqrt(m.count) * 2, 22), title: `${m.count} record${m.count === 1 ? "" : "s"} around here`,
  })), [s]);

  if (!s) return <main className="grid min-h-screen place-items-center bg-gray-50 px-4">{error ? <p className="card p-8 text-gray-700">{error}</p> : <Spinner />}</main>;
  const facts: [string, React.ReactNode][] = [
    ["Ethics approval", s.ethics], ["Funding", s.funding], ["Contact", s.contact],
    ["Data licence", s.licence && (LICENCES.find((l) => l.id === s.licence)?.name ?? s.licence)],
    ["Dataset", s.doi && <a key="d" className="font-semibold text-moss-700 underline" href={`https://doi.org/${s.doi}`}>doi.org/{s.doi}</a>],
  ].filter(([, v]) => v) as [string, React.ReactNode][];

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="stage px-4 pb-24 pt-12 text-white">
        <div className="mx-auto max-w-4xl">
          <h1 className="max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">{s.title}</h1>
          <p className="mt-4 text-moss-100/90">
            {s.authors.map((a, i) => <span key={i}>{i > 0 && " · "}{a.orcid ? <a className="underline decoration-white/40" href={`https://orcid.org/${a.orcid}`}>{a.name}</a> : a.name}{a.affiliation && <span className="text-moss-100/60">, {a.affiliation}</span>}</span>)}
          </p>
        </div>
      </header>
      <main className="mx-auto -mt-14 max-w-4xl space-y-6 px-4 pb-14">
        <section className="card grid gap-6 p-6 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="num text-4xl text-gray-900">{s.records.toLocaleString()}</p>
            <p className="text-gray-600">record{s.records === 1 ? "" : "s"} collected{s.last_record && <>, the last on {new Date(`${s.last_record}T12:00`).toLocaleDateString(undefined, { dateStyle: "long" })}</>}</p>
          </div>
          {s.forms.length > 0 && (
            <div className="flex flex-col gap-2">
              {s.forms.map((f) => <a key={f.token} href={`/p/${f.token}`} className="btn-primary px-6 py-3 text-base">{s.forms.length > 1 ? f.name : "Take part"} <ArrowRight size={17} /></a>)}
            </div>
          )}
        </section>
        {s.summary && <section className="card p-6"><h2 className="text-xl font-bold">About the study</h2><p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-gray-800">{s.summary}</p></section>}
        {shapes.length > 0 && <section className="card p-6"><h2 className="text-xl font-bold">Where records come from</h2><p className="mb-3 mt-1 text-sm text-gray-600">Positions are rounded to about 11 km, so no exact place is shown.</p><MapView shapes={shapes} className="h-96" /></section>}
        {s.methods && <section className="card p-6"><h2 className="text-xl font-bold">How the data is collected</h2><p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-gray-800">{s.methods}</p></section>}
        {facts.length > 0 && <dl className="card grid gap-4 p-6 sm:grid-cols-2">{facts.map(([k, v]) => <div key={k}><dt className="text-sm text-gray-500">{k}</dt><dd className="text-gray-900">{v}</dd></div>)}</dl>}
        <p className="text-center text-xs text-gray-500">Collected with Questbee, on the study&apos;s own server</p>
      </main>
    </div>
  );
}
