"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Check, Flag, PenLine, X } from "lucide-react";
import api, { errorText } from "@/lib/api";
import { checkValue, FormField, OTHER, splitOther } from "@/lib/form";
import { toNumber } from "@/lib/relevant";
import { STATUS } from "@/lib/study";
import Spinner from "./Spinner";
import { useToast } from "./Toast";

const MapView = dynamic(() => import("./MapView"), { ssr: false });
const MEDIA = ["photo", "audio", "file", "signature"];
const FIXED = [...MEDIA, "geotrace", "route", "calculated", "geopoint"];

interface Media { id: string; field_name: string; mime_type: string; size_bytes: number }
interface Detail {
  id: string; form_name: string; version_num: number; schema_fields: FormField[]; data_json: Record<string, any>; collected_at: string | null; submitted_at: string;
  submitted_by_email: string | null; source: string | null; review_status: string; review_note: string | null; reviewed_by: string | null;
  problems: { field_id: string; message: string }[]; media_files: Media[];
  edits: { field_id: string; old_value: any; new_value: any; reason: string; user_email: string; created_at: string }[];
}

function show(f: FormField, v: any): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "—";
  const name = (x: any) => f.options?.find((o) => o.value === x)?.label ?? String(x);
  if (f.type === "select_one_other") { const { value, other } = splitOther(v); return value === OTHER ? `${f.other_text_label || "Other"}: ${other}` : name(value); }
  if (f.type === "select_one") return name(v);
  if (f.type === "select_multiple") return (Array.isArray(v) ? v : [v]).map(name).join(", ");
  if (f.type === "geopoint" && v.latitude != null) return `${v.latitude.toFixed(6)}, ${v.longitude.toFixed(6)}${v.accuracy != null ? ` (±${Math.round(v.accuracy)} m)` : ""}`;
  if (f.type === "geotrace" && Array.isArray(v)) return `${v.length} points`;
  if (f.type === "route" && v.distance_meters != null) return `${(v.distance_meters / 1000).toFixed(2)} km`;
  if (f.type === "timestamp") return new Date(v).toLocaleString();
  if (typeof v === "object") return JSON.stringify(v);
  return `${v}${f.unit ? ` ${f.unit}` : ""}`;
}

function MediaPreview({ media }: { media: Media }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made = "", gone = false;
    api.get(`/media/${media.id}`, { responseType: "blob" }).then((r) => { if (!gone) { made = URL.createObjectURL(r.data); setUrl(made); } }).catch(() => setFailed(true));
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [media.id]);
  if (failed) return <p className="text-sm text-red-700">This file couldn&apos;t be loaded.</p>;
  if (!url) return <p className="text-sm text-gray-500">Loading…</p>;
  if (media.mime_type.startsWith("image/")) {
    // An SVG opened in its own tab can run scripts; inside <img> it can't.
    // eslint-disable-next-line @next/next/no-img-element
    if (media.mime_type.includes("svg")) return <img src={url} alt={media.field_name} className="max-h-56 max-w-full rounded-lg border border-gray-200" />;
    // eslint-disable-next-line @next/next/no-img-element
    return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={media.field_name} className="max-h-56 max-w-full rounded-lg border border-gray-200" /></a>;
  }
  if (media.mime_type.startsWith("audio/")) return <audio controls src={url} className="w-full" />;
  return <a href={url} download className="text-sm font-semibold text-moss-700 underline">Download ({Math.max(1, Math.round(media.size_bytes / 1024))} KB)</a>;
}

function Correct({ f, value, onSave, onCancel }: { f: FormField; value: any; onSave: (v: any, reason: string) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState<any>(f.type === "select_multiple" ? value ?? [] : value ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const cls = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
  const type = ({ date: "date", time: "time", datetime: "datetime-local" } as Record<string, string>)[f.type] ?? "text";
  const clean = v === "" ? null : f.type === "number" ? toNumber(v) ?? v : v;
  const bad = checkValue(f, clean);
  const choice = v && typeof v === "object" && !Array.isArray(v) ? v.choice : v;
  return (
    <form className="mt-2 space-y-2 rounded-xl bg-gray-50 p-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(clean, reason); setBusy(false); }}>
      {f.type === "select_multiple" ? f.options?.map((o) => <label key={o.value} className="flex gap-2 text-sm"><input type="checkbox" checked={v.includes(o.value)} onChange={() => setV(v.includes(o.value) ? v.filter((x: string) => x !== o.value) : [...v, o.value])} />{o.label}</label>)
        : f.type.startsWith("select") ? <>
          <select autoFocus aria-label="Corrected value" className={cls} value={choice ?? ""} onChange={(e) => setV(e.target.value === OTHER ? { choice: OTHER, other: "" } : e.target.value)}>
            <option value="">No answer</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}{f.type === "select_one_other" && <option value={OTHER}>{f.other_text_label || "Other"}</option>}
          </select>
          {choice === OTHER && <input aria-label="Other" className={cls} value={v.other ?? ""} onChange={(e) => setV({ choice: OTHER, other: e.target.value })} />}
        </> : f.type === "textarea" ? <textarea autoFocus aria-label="Corrected value" rows={3} className={cls} value={v} onChange={(e) => setV(e.target.value)} />
          : <input autoFocus aria-label="Corrected value" type={type} className={cls} value={v} onChange={(e) => setV(e.target.value)} />}
      {bad && <p className="text-sm text-brand-800">{bad}</p>}
      <input aria-label="Reason" placeholder="Why? For example: typed 71 instead of 7.1" className={cls} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2"><button className="btn-primary" disabled={busy || reason.trim().length < 3}>Save correction</button><button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

/** One record, beside the page: every answer, its checks, its corrections, and the decision on it. */
export default function RecordPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged?: (status?: string) => void }) {
  const { toast } = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [staff, setStaff] = useState(false);

  const load = useCallback(() => api.get(`/submissions/${id}`).then((r) => setD(r.data)).catch((e) => setError(errorText(e, "This record couldn't be opened."))), [id]);
  useEffect(() => { setD(null); setError(""); setEditing(null); load(); }, [load]);
  useEffect(() => { api.get("/auth/me").then((r) => setStaff(["admin", "manager"].includes(r.data.role))).catch(() => {}); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  async function mark(status: string) {
    try {
      const { data } = await api.post("/submissions/review", { ids: [id], status });
      const was = data.before[0].status;
      await load(); onChanged?.(status);
      toast(`Marked ${STATUS[status].label.toLowerCase()}.`, "success", { label: "Undo", run: async () => { await api.post("/submissions/review", { ids: [id], status: was }); load(); onChanged?.(was); } });
    } catch (e) { toast(errorText(e, "Couldn't save that."), "error"); }
  }
  async function note(text: string) {
    if (text === (d?.review_note ?? "")) return;
    try { await api.post("/submissions/review", { ids: [id], status: d!.review_status, note: text }); toast("Note saved."); } catch (e) { toast(errorText(e, "Couldn't save the note."), "error"); }
  }
  async function correct(field_id: string, value: any, reason: string) {
    try { await api.patch(`/submissions/${id}/answers`, { field_id, value, reason }); setEditing(null); await load(); onChanged?.(); toast("Corrected. The first value is kept in the history."); }
    catch (e) { toast(errorText(e, "Couldn't save the correction."), "error"); }
  }

  const labels = useMemo(() => {
    const out: Record<string, FormField> = {};
    const walk = (fs: FormField[]) => fs.forEach((f) => { out[f.id] = f; walk(f.fields ?? []); });
    walk(d?.schema_fields ?? []);
    return out;
  }, [d]);

  function rows(fields: FormField[], data: Record<string, any>, inRepeat = false): React.ReactNode {
    return fields.map((f) => {
      if (["note", "divider"].includes(f.type)) return null;
      const v = data?.[f.id];
      if (f.type === "group") return <section key={f.id} className="rounded-xl border border-gray-200 p-3"><h4 className="mb-2 text-sm font-bold">{f.label || f.id}</h4><div className="space-y-3">{rows(f.fields ?? [], v ?? {}, inRepeat)}</div></section>;
      if (f.type === "repeat") {
        const list = Array.isArray(v) ? v : [];
        return <section key={f.id}><h4 className="text-sm font-bold">{f.label || f.id} <span className="font-normal text-gray-600">({list.length})</span></h4>{list.map((r, i) => <div key={i} className="mt-2 space-y-3 rounded-xl border border-gray-200 p-3">{rows(f.fields ?? [], r, true)}</div>)}</section>;
      }
      const media = MEDIA.includes(f.type) ? d!.media_files.filter((m) => m.field_name === f.id) : [];
      const bad = d!.problems.find((p) => p.field_id === f.id);
      const edited = d!.edits.some((e) => e.field_id === f.id);
      return (
        <div key={f.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-gray-600">{f.label || f.id}{edited && <span className="ml-1.5 font-semibold text-brand-800">corrected</span>}</p>
              {!media.length && <p className="break-words text-[15px] text-gray-900">{show(f, v)}</p>}
            </div>
            {staff && !inRepeat && !FIXED.includes(f.type) && editing !== f.id && <button aria-label={`Correct ${f.label || f.id}`} title="Correct" className="flex-shrink-0 rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900" onClick={() => setEditing(f.id)}><PenLine size={14} /></button>}
          </div>
          {bad && <p className="mt-0.5 flex items-start gap-1 text-sm text-brand-800"><AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />{bad.message}</p>}
          <div className="space-y-2">{media.map((m) => <MediaPreview key={m.id} media={m} />)}</div>
          {f.type === "geopoint" && v?.latitude != null && <div className="mt-1.5"><MapView className="h-40" shapes={[{ geometry: { type: "Point", coordinates: [v.longitude, v.latitude] } }]} /></div>}
          {editing === f.id && <Correct f={f} value={v} onSave={(x, why) => correct(f.id, x, why)} onCancel={() => setEditing(null)} />}
        </div>
      );
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label="Close" className="hidden flex-1 bg-gray-900/30 sm:block" onClick={onClose} />
      <aside role="dialog" aria-label="Record" className="flex w-full flex-col bg-white shadow-xl sm:max-w-md">
        <header className="flex items-start justify-between gap-3 border-b border-gray-200 p-5">
          <div>
            <h2 className="text-lg font-bold leading-tight">{d?.form_name ?? "Record"}</h2>
            {d && <p className="mt-0.5 text-sm text-gray-600">{new Date(d.collected_at ?? d.submitted_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {d.submitted_by_email ?? (d.source === "public" ? "public link" : d.source ?? "unknown")} · version {d.version_num}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"><X size={18} /></button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error ? <p className="text-red-700">{error}</p> : !d ? <Spinner /> : <>
            {rows(d.schema_fields, d.data_json)}
            {d.edits.length > 0 && <section className="border-t border-gray-200 pt-4"><h3 className="text-sm font-bold">Corrections</h3><ul className="mt-2 space-y-3">{d.edits.map((e, i) => <li key={i} className="text-sm"><p><span className="font-semibold">{labels[e.field_id]?.label || e.field_id}</span>: <s className="text-gray-500">{show(labels[e.field_id] ?? { id: "", type: "text" }, e.old_value)}</s> → {show(labels[e.field_id] ?? { id: "", type: "text" }, e.new_value)}</p><p className="text-gray-600">{e.reason} · {e.user_email}, {new Date(e.created_at).toLocaleDateString()}</p></li>)}</ul></section>}
            {staff && <label className="block border-t border-gray-200 pt-4 text-sm font-bold">Note<textarea key={d.id} defaultValue={d.review_note ?? ""} onBlur={(e) => note(e.target.value.trim())} rows={2} placeholder="For the team" className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal" /></label>}
          </>}
        </div>
        {d && staff && (
          <footer className="flex flex-wrap items-center gap-2 border-t border-gray-200 p-4">
            <span className={`chip mr-auto ${STATUS[d.review_status]?.chip}`}>{STATUS[d.review_status]?.label}</span>
            {d.review_status !== "rejected" && <button className="btn-ghost" onClick={() => mark("rejected")}><X size={14} /> Reject</button>}
            {d.review_status !== "flagged" && <button className="btn-ghost" onClick={() => mark("flagged")}><Flag size={14} /> Flag</button>}
            {d.review_status !== "approved" && <button className="btn-primary" onClick={() => mark("approved")}><Check size={14} /> Approve</button>}
          </footer>
        )}
      </aside>
    </div>
  );
}
