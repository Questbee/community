"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { download, resolveApiUrl } from "@/lib/api";
import { useToast } from "./Toast";

const SINGLE = [
  { id: "csv", label: "Table with question texts (CSV)" }, { id: "geojson", label: "Positions (GeoJSON)" },
  { id: "gpx", label: "Routes (GPX)" }, { id: "media", label: "Photos and files (ZIP)" }, { id: "package", label: "Classic package (ZIP)" },
];

/** Everything that takes data out of Questbee, the research package first. */
export default function ExportPanel({ formId }: { formId: string }) {
  const { toast } = useToast();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [places, setPlaces] = useState("2");
  const [busy, setBusy] = useState("");

  async function get(kind: string, path: string) {
    setBusy(kind);
    const q = new URLSearchParams({ form_id: formId, ...(from && { from }), ...(to && { to }) });
    try { await download(`/submissions/export/${path}${path.includes("?") ? "&" : "?"}${q}`, "questbee-export.zip"); toast("Downloaded."); }
    catch { toast("The export didn't work. Check that the server is running and try again.", "error"); } finally { setBusy(""); }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
        <span className="font-semibold">Collected from</span><input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-gray-300 px-2 py-1.5" />
        <span>to</span><input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-gray-300 px-2 py-1.5" /><span className="text-gray-500">(empty means everything)</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col p-6">
          <h3 className="text-lg font-bold">Research package</h3>
          <p className="mt-1 flex-1 text-sm leading-relaxed text-gray-700">For you and your team. Tidy tables, a codebook that explains every column, scripts that load it all in R and Python, the log of corrections, and the photos.</p>
          <button className="btn-primary mt-4 self-start" disabled={!!busy} onClick={() => get("research", "research")}><Download size={15} />{busy === "research" ? "Preparing…" : "Download"}</button>
        </section>
        <section className="card flex flex-col p-6">
          <h3 className="text-lg font-bold">Package to publish</h3>
          <p className="mt-1 flex-1 text-sm leading-relaxed text-gray-700">For a journal, a repository or colleagues elsewhere. Leaves out personal questions, photos and rejected records, rounds positions, and adds a checklist to go through before you publish.</p>
          <label className="mt-3 text-sm text-gray-700">Round positions to <select value={places} onChange={(e) => setPlaces(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1"><option value="3">about 100 m</option><option value="2">about 1 km</option><option value="1">about 11 km</option><option value="0">about 110 km</option></select></label>
          <button className="btn-primary mt-4 self-start" disabled={!!busy} onClick={() => get("share", `research?share=true&places=${places}`)}><Download size={15} />{busy === "share" ? "Preparing…" : "Download"}</button>
        </section>
      </div>
      <section>
        <h3 className="text-sm font-semibold text-gray-800">Single files</h3>
        <div className="mt-2 flex flex-wrap gap-2">{SINGLE.map((s) => <button key={s.id} className="btn-ghost" disabled={!!busy} onClick={() => get(s.id, s.id)}>{busy === s.id ? "Preparing…" : s.label}</button>)}</div>
      </section>
      <details className="text-sm text-gray-700">
        <summary className="cursor-pointer font-semibold text-gray-800">Keep an analysis up to date from R or Python</summary>
        <p className="mt-2">Create a key that can read answers on the API Keys page, then:</p>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-moss-950 p-4 font-mono text-xs leading-relaxed text-moss-100">{`# R
records <- read.csv(url("${resolveApiUrl()}/headless/forms/${formId}/records.csv",
                        headers = c("X-API-Key" = Sys.getenv("QUESTBEE_KEY"))))

# Python
import os, io, requests, pandas as pd
r = requests.get("${resolveApiUrl()}/headless/forms/${formId}/records.csv",
                 headers={"X-API-Key": os.environ["QUESTBEE_KEY"]})
records = pd.read_csv(io.StringIO(r.text))`}</pre>
      </details>
    </div>
  );
}
