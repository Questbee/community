"use client";

/** Fills in a form: used by the signed-in web form and by public links. */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Camera, Check, Crosshair, FileText, MapPin, Paperclip, Plus, Trash2 } from "lucide-react";
import { buildAnswers, defaults, findProblems, FormField, FormSchema, localDate, localTime, OTHER, Problem, progress, scope, translate } from "@/lib/form";
import { evaluateRelevant, FormValues, toNumber } from "@/lib/relevant";
import { newId } from "@/lib/browser";
import { Words, wordsFor } from "@/lib/words";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

export interface Attachment { field: string; file: File }
export interface Sent { left: Attachment[]; retry?: (a: Attachment[]) => Promise<Attachment[]> }

interface Props {
  name: string;
  schema: FormSchema;
  /** Answers are kept under this key in the browser until they're sent. */
  draftKey: string;
  thanks?: string;
  /** `id` stays the same when a send is repeated, so a lost reply never makes a second record. */
  onSend: (data: FormValues, files: Attachment[], id: string, startedAt: string) => Promise<Sent>;
}

type Files = Record<string, File[]>;
interface Ctx {
  w: Words; problems: Record<string, string>; files: Files; setFiles: (path: string, f: File[]) => void;
}
const RunnerCtx = createContext<Ctx>(null as unknown as Ctx);

const input = "w-full rounded-xl border border-gray-300 bg-white px-3.5 py-3 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 read-only:bg-gray-50 read-only:text-gray-500";

function Frame({ f, path, children, group }: { f: FormField; path: string; children: React.ReactNode; group?: boolean }) {
  const { problems } = useContext(RunnerCtx);
  const bad = problems[path];
  const Tag = group ? "fieldset" : "div";
  const Label = group ? "legend" : "label";
  return (
    <Tag id={`q-${path}`} className={`mb-6 scroll-mt-24 ${bad ? "rounded-xl border-l-4 border-red-400 pl-3" : ""}`}>
      <Label {...(group ? {} : { htmlFor: `i-${path}` })} className="block text-[15px] font-semibold text-gray-900">
        {f.label || f.id}{f.required && <span className="ml-1 text-red-600" aria-hidden>*</span>}
      </Label>
      {f.hint && <p className="mt-0.5 text-sm text-gray-600">{f.hint}</p>}
      <div className="mt-2">{children}</div>
      {bad && <p className="mt-1.5 text-sm font-medium text-red-700" role="alert">{bad}</p>}
    </Tag>
  );
}

interface QP { f: FormField; path: string; value: any; onChange: (v: any) => void }

function TextQ({ f, path, value, onChange }: QP) {
  const { w } = useContext(RunnerCtx);
  const type = ({ email: "email", phone: "tel", date: "date", time: "time", datetime: "datetime-local" } as Record<string, string>)[f.type] ?? "text";
  const common = { id: `i-${path}`, value: value ?? "", readOnly: f.read_only, className: input, onChange: (e: any) => onChange(e.target.value) };
  if (f.type === "textarea") return <Frame f={f} path={path}><textarea rows={4} {...common} /></Frame>;
  const timed = ["date", "time", "datetime"].includes(f.type);
  return (
    <Frame f={f} path={path}>
      <div className="flex items-center gap-2">
        <input type={type} inputMode={f.type === "number" ? "decimal" : undefined} autoComplete="off" {...common}
          // A comma is how much of the world writes decimals.
          onChange={(e) => onChange(f.type === "number" ? e.target.value.replace(/^([+-]?\d*),(\d*)$/, "$1.$2") : e.target.value)} />
        {f.unit && <span className="flex-shrink-0 text-sm font-medium text-gray-600">{f.unit}</span>}
        {timed && !f.read_only && (
          <button type="button" className="btn-ghost flex-shrink-0 py-3" onClick={() => onChange(f.type === "date" ? localDate() : f.type === "time" ? localTime() : `${localDate()}T${localTime()}`)}>{w.now}</button>
        )}
      </div>
    </Frame>
  );
}

function ChoiceQ({ f, path, value, onChange }: QP) {
  const { w } = useContext(RunnerCtx);
  const many = f.type === "select_multiple", withOther = f.type === "select_one_other";
  const chosen: string[] = many ? (Array.isArray(value) ? value : []) : [value && typeof value === "object" ? value.choice : value];
  const options = [...(f.options ?? []), ...(withOther ? [{ value: OTHER, label: f.other_text_label || w.other }] : [])];
  function pick(v: string) {
    if (many) onChange(chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v]);
    else if (v === OTHER) onChange({ choice: OTHER, other: value?.other ?? "" });
    else onChange(v === value && !f.required ? null : v);
  }
  return (
    <Frame f={f} path={path} group>
      <div className={`grid gap-2 ${options.length > 3 && options.every((o) => o.label.length < 22) ? "sm:grid-cols-2" : ""}`}>
        {options.map((o) => {
          const on = chosen.includes(o.value);
          return (
            <label key={o.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition ${on ? "border-moss-500 bg-moss-50" : "border-gray-300 bg-white hover:border-gray-400"}`}>
              <input type={many ? "checkbox" : "radio"} name={path} checked={on} disabled={f.read_only} onChange={() => pick(o.value)} className="h-4 w-4 accent-moss-600" />
              <span className="text-[15px] text-gray-900">{o.label}</span>
            </label>
          );
        })}
      </div>
      {withOther && chosen[0] === OTHER && (
        <input aria-label={w.specify} placeholder={w.specify} autoFocus value={value?.other ?? ""} onChange={(e) => onChange({ choice: OTHER, other: e.target.value })} className={`${input} mt-2`} />
      )}
    </Frame>
  );
}

function PlaceQ({ f, path, value, onChange }: QP) {
  const { w } = useContext(RunnerCtx);
  const [mode, setMode] = useState<"" | "map" | "type">("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState<[string, string]>(["", ""]);
  const has = value?.latitude != null;
  const shapes = useMemo(() => (has ? [{ geometry: { type: "Point", coordinates: [value.longitude, value.latitude] }, radius: 9 }] : []), [has, value]);

  function set(latitude: number, longitude: number, extra = {}) {
    onChange({ latitude, longitude, ...extra, captured_at: new Date().toISOString() });
    setFailed(false);
  }
  function locate() {
    // Browsers only share the position with secure (https) pages.
    if (!navigator.geolocation || !window.isSecureContext) { setFailed(true); setMode("map"); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setBusy(false); set(p.coords.latitude, p.coords.longitude, { accuracy: p.coords.accuracy, altitude: p.coords.altitude, method: "gps" }); },
      () => { setBusy(false); setFailed(true); setMode("map"); },
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  }
  function type(i: 0 | 1, s: string) {
    const next: [string, string] = i ? [typed[0], s] : [s, typed[1]];
    setTyped(next);
    const lat = toNumber(next[0].replace(",", ".")), lon = toNumber(next[1].replace(",", "."));
    if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) set(lat, lon, { method: "typed" });
    else onChange(null);
  }
  return (
    <Frame f={f} path={path} group>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost py-3" onClick={locate} disabled={busy}><Crosshair size={16} />{busy ? w.locating : w.locate}</button>
        <button type="button" className="btn-ghost py-3" aria-pressed={mode === "map"} onClick={() => setMode(mode === "map" ? "" : "map")}><MapPin size={16} />{w.onMap}</button>
        <button type="button" className="btn-ghost py-3" aria-pressed={mode === "type"} onClick={() => setMode(mode === "type" ? "" : "type")}>{w.typed}</button>
      </div>
      {failed && <p className="mt-2 text-sm text-brand-800">{w.noGps}</p>}
      {mode === "map" && <div className="mt-2"><MapView shapes={shapes} fit={false} onPick={(la, lo) => set(+la.toFixed(6), +lo.toFixed(6), { method: "map" })} className="h-72" /></div>}
      {mode === "type" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[w.lat, w.lon].map((l, i) => <input key={l} aria-label={l} placeholder={l} inputMode="text" value={typed[i]} onChange={(e) => type(i as 0 | 1, e.target.value)} className={input} />)}
        </div>
      )}
      {has && (
        <p className="mt-2 flex items-center gap-2 font-mono text-sm text-moss-700">
          <Check size={15} /> {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}{value.accuracy != null && ` (${w.accuracy} ${Math.round(value.accuracy)} m)`}
          <button type="button" className="font-sans font-semibold text-gray-600 underline" onClick={() => { onChange(null); setTyped(["", ""]); }}>{w.clear}</button>
        </p>
      )}
    </Frame>
  );
}

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return file.type.startsWith("image/") && url ? <img src={url} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <FileText className="text-gray-500" />;
}

function FileQ({ f, path, onChange }: QP) {
  const { w, files, setFiles } = useContext(RunnerCtx);
  const list = files[path] ?? [];
  const photo = f.type === "photo", most = photo ? f.max_photos ?? 1 : 1;
  function put(next: File[]) {
    setFiles(path, next);
    onChange(next.length ? (photo ? next.map((x) => x.name) : next[0].name) : null);
  }
  return (
    <Frame f={f} path={path} group>
      {list.map((file, i) => (
        <div key={i} className="mb-2 flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-2">
          <Thumb file={file} /><span className="min-w-0 flex-1 truncate text-sm text-gray-700">{file.name}</span>
          <button type="button" aria-label={w.remove} className="rounded-lg p-2 text-gray-500 hover:text-red-600" onClick={() => put(list.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
        </div>
      ))}
      {list.length < most && (
        <label className="btn-ghost cursor-pointer py-3">
          {photo ? <Camera size={16} /> : <Paperclip size={16} />}{photo ? w.addPhoto : w.addFile}
          <input type="file" className="sr-only" accept={photo ? "image/jpeg,image/png,image/webp,image/heic" : f.type === "audio" ? "audio/*" : "application/pdf,image/*,audio/*"}
            onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) put([...list, await smaller(unique(x, list))]); }} />
        </label>
      )}
    </Frame>
  );
}

/** Two photos both called image.jpg must stay two photos. */
function unique(file: File, have: File[]): File {
  const taken = have.some((h) => h.name === file.name);
  return taken ? new File([file], `${have.length + 1}_${file.name}`, { type: file.type }) : file;
}

/** Phone photos are often 5–10 MB: too much for a weak signal, and more than most studies need. */
async function smaller(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.88));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

function SignatureQ({ f, path, onChange }: QP) {
  const { w, files, setFiles } = useContext(RunnerCtx);
  const pad = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const at = (e: React.PointerEvent): [number, number] => {
    const r = pad.current!.getBoundingClientRect();
    return [(e.clientX - r.left) * (pad.current!.width / r.width), (e.clientY - r.top) * (pad.current!.height / r.height)];
  };
  return (
    <Frame f={f} path={path} group>
      <canvas ref={pad} width={700} height={220} className="w-full touch-none rounded-xl border border-gray-300 bg-white" aria-label={f.label}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const c = pad.current!.getContext("2d")!, p = at(e);
          c.lineWidth = 3; c.lineCap = "round"; c.strokeStyle = "#1b211a";
          c.beginPath(); c.moveTo(...last.current); c.lineTo(...p); c.stroke();
          last.current = p;
        }}
        onPointerUp={() => { last.current = null; pad.current!.toBlob((b) => { if (b) { setFiles(path, [new File([b], "signature.png", { type: "image/png" })]); onChange("signature.png"); } }); }} />
      {!!files[path]?.length && <button type="button" className="mt-1 text-sm font-semibold text-gray-600 underline" onClick={() => { pad.current!.getContext("2d")!.clearRect(0, 0, 700, 220); setFiles(path, []); onChange(null); }}>{w.clear}</button>}
    </Frame>
  );
}

function Questions({ fields, values, all, prefix, set }: {
  fields: FormField[]; values: FormValues; all: FormValues; prefix: string; set: (id: string, v: any) => void;
}) {
  const { w, files, setFiles, problems } = useContext(RunnerCtx);
  return (
    <>
      {fields.map((f) => {
        if (f.type === "hidden" || !evaluateRelevant(f.relevant, all)) return null;
        const path = prefix + f.id;
        const p: QP = { f, path, value: values?.[f.id], onChange: (v) => set(f.id, v) };
        switch (f.type) {
          case "divider": return <hr key={path} className="my-6 border-gray-200" />;
          case "note": return <div key={path} className="mb-6 whitespace-pre-line rounded-xl bg-brand-50 px-4 py-3 text-[15px] text-brand-900">{f.body || f.label}</div>;
          case "calculated": {
            const v = all[f.id];
            return f.label && v !== null && v !== undefined && v !== "" ? (
              <p key={path} className="mb-6 rounded-xl bg-gray-50 px-4 py-3 text-[15px] text-gray-700">{f.label}: <strong className="text-gray-900">{typeof v === "number" ? +v.toFixed(4) : String(v)}{f.unit ? ` ${f.unit}` : ""}</strong></p>
            ) : null;
          }
          case "select_one": case "select_multiple": case "select_one_other": return <ChoiceQ key={path} {...p} />;
          case "geopoint": return <PlaceQ key={path} {...p} />;
          case "photo": case "audio": case "file": return <FileQ key={path} {...p} />;
          case "signature": return <SignatureQ key={path} {...p} />;
          case "geotrace": case "route": return <Frame key={path} f={f} path={path} group><p className="text-sm text-gray-600">{w.phoneOnly}</p></Frame>;
          case "timestamp": return <Frame key={path} f={f} path={path} group><p className="text-[15px] text-gray-700">{p.value ? new Date(p.value).toLocaleString() : ""} {!f.read_only && <button type="button" className="ml-2 font-semibold text-gray-600 underline" onClick={() => p.onChange(new Date().toISOString())}>{w.now}</button>}</p></Frame>;
          case "group":
            return (
              <section key={path} className="mb-6 rounded-2xl border border-gray-200 p-4 pb-0 sm:p-5 sm:pb-0">
                <h2 className="mb-4 text-lg font-bold text-gray-900">{f.label || f.id}</h2>
                <Questions fields={f.fields ?? []} values={p.value ?? {}} all={all} prefix={`${path}.`} set={(id, v) => p.onChange((old: FormValues) => ({ ...(old ?? {}), [id]: typeof v === "function" ? v(old?.[id]) : v }))} />
              </section>
            );
          case "repeat": {
            const rows: FormValues[] = Array.isArray(p.value) ? p.value : [];
            const change = (fn: (r: FormValues[]) => FormValues[]) => p.onChange((old: any) => fn(Array.isArray(old) ? old : []));
            return (
              <section key={path} id={`q-${path}`} className="mb-6 scroll-mt-24">
                <h2 className="text-lg font-bold text-gray-900">{f.label || f.id}{f.required && <span className="ml-1 text-red-600">*</span>}</h2>
                {f.hint && <p className="text-sm text-gray-600">{f.hint}</p>}
                {rows.map((row, i) => (
                  <div key={i} className="mt-3 rounded-2xl border border-gray-200 p-4 pb-0 sm:p-5 sm:pb-0">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="font-semibold text-gray-700">{f.label} {i + 1}</h3>
                      <button type="button" className="flex items-center gap-1 rounded-lg p-1.5 text-sm font-semibold text-gray-600 hover:text-red-600" onClick={() => {
                        change((r) => r.filter((_, j) => j !== i));
                        // Files are kept by place on the page, so the ones below move up with their entry.
                        const at = `${path}.`;
                        for (let j = i; j < rows.length; j++) {
                          const from = Object.keys(files).filter((k) => k.startsWith(`${at}${j + 1}.`)), here = Object.keys(files).filter((k) => k.startsWith(`${at}${j}.`));
                          here.forEach((k) => setFiles(k, []));
                          from.forEach((k) => setFiles(`${at}${j}.${k.slice(`${at}${j + 1}.`.length)}`, files[k]));
                        }
                      }}><Trash2 size={14} />{w.remove}</button>
                    </div>
                    <Questions fields={f.fields ?? []} values={row} all={scope(f.fields ?? [], row, all)} prefix={`${path}.${i}.`}
                      set={(id, v) => change((r) => r.map((x, j) => (j === i ? { ...x, [id]: typeof v === "function" ? v(x[id]) : v } : x)))} />
                  </div>
                ))}
                {problems[path] && <p className="mt-2 text-sm font-medium text-red-700">{problems[path]}</p>}
                {rows.length < (f.max_count || 200) && (
                  <button type="button" className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 py-3 text-sm font-semibold text-gray-700 hover:border-brand-400" onClick={() => change((r) => [...r, defaults(f.fields ?? [])])}>
                    <Plus size={16} />{f.button_label || w.add}
                  </button>
                )}
              </section>
            );
          }
          default: return <TextQ key={path} {...p} />;
        }
      })}
    </>
  );
}

export default function FormRunner({ name, schema, draftKey, thanks, onSend }: Props) {
  const [lang, setLang] = useState<string | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [files, setFilesState] = useState<Files>({});
  const [ready, setReady] = useState(false);
  const [tried, setTried] = useState(false);
  const [state, setState] = useState<"edit" | "sending" | "sent">("edit");
  const [error, setError] = useState("");
  const [sent, setSent] = useState<Sent>({ left: [] });
  const started = useRef(new Date().toISOString());
  const ident = useRef("");

  const w = useMemo(() => (ready ? wordsFor(lang ?? schema.default_language) : wordsFor("(en)")), [lang, schema.default_language, ready]);
  const fields = useMemo(() => translate(schema.fields, lang), [schema.fields, lang]);
  const all = useMemo(() => scope(schema.fields, values), [schema.fields, values]);
  const problems: Problem[] = useMemo(() => (tried ? findProblems(fields, values, all, "", w) : []), [tried, fields, values, all, w]);

  useEffect(() => {
    let kept: any = null;
    try { kept = JSON.parse(localStorage.getItem(draftKey) ?? "null"); } catch { /* private mode, or not ours */ }
    setValues(kept?.values ?? defaults(schema.fields));
    if (kept?.started) started.current = kept.started;
    ident.current = kept?.id ?? newId();
    const mine = navigator.language.slice(0, 2).toLowerCase();
    setLang(kept?.lang ?? schema.languages?.find((l) => new RegExp(`\\(${mine}`, "i").test(l)) ?? null);
    setReady(true);
  }, [draftKey, schema]);

  useEffect(() => {
    if (!ready || state !== "edit") return;
    const t = setTimeout(() => {
      try { localStorage.setItem(draftKey, JSON.stringify({ values: withoutFiles(schema.fields, values), lang, started: started.current, id: ident.current })); } catch { /* full or blocked */ }
    }, 400);
    return () => clearTimeout(t);
  }, [values, lang, ready, state, draftKey, schema.fields]);

  const setFiles = useCallback((path: string, f: File[]) => setFilesState((old) => {
    const next = { ...old };
    if (f.length) next[path] = f; else delete next[path];
    return next;
  }), []);

  async function send() {
    setTried(true);
    setError("");
    const found = findProblems(fields, values, all, "", w);
    if (found.length) {
      document.getElementById(`q-${found[0].path}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setState("sending");
    try {
      const data = buildAnswers(schema.fields, values, all);
      const list = Object.entries(files).flatMap(([path, fs]) => fs.map((file) => ({ field: path.split(".").pop()!, file })));
      setSent(await onSend(data, list, ident.current, started.current));
      try { localStorage.removeItem(draftKey); } catch { /* nothing kept */ }
      setState("sent");
      window.scrollTo({ top: 0 });
    } catch (e) {
      const detail = (e as any)?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : w.offline);
      setState("edit");
    }
  }

  function again() {
    setValues(defaults(schema.fields)); setFilesState({}); setTried(false); setSent({ left: [] }); setState("edit");
    started.current = new Date().toISOString();
    ident.current = newId();
  }

  if (!ready) return null;
  if (state === "sent") {
    return (
      <div className="card rise p-8 text-center">
        <span className="tile tile-moss mx-auto h-16 w-16"><Check size={30} /></span>
        <h1 className="mt-4 text-2xl font-bold">{w.thanks}</h1>
        <p className="mt-1 whitespace-pre-line text-gray-600">{thanks || w.thanksBody}</p>
        {sent.left.length > 0 && (
          <div className="mx-auto mt-4 max-w-sm rounded-xl bg-brand-50 p-4 text-sm text-brand-900">
            <p>{w.filesLeft}</p>
            <button className="btn-primary mt-3" onClick={async () => { const left = await sent.retry!(sent.left); setSent({ ...sent, left }); }}>{w.retry}</button>
          </div>
        )}
        <button onClick={again} className="btn-ghost mt-6">{w.another}</button>
      </div>
    );
  }

  const byPath = Object.fromEntries(problems.map((p) => [p.path, p.message]));
  return (
    <RunnerCtx.Provider value={{ w, problems: byPath, files, setFiles }}>
      {schema.settings?.show_progress_bar !== false && (
        <div className="fixed inset-x-0 top-0 z-50 h-1.5 bg-gray-200" aria-hidden><div className="h-full bg-brand-500 transition-all" style={{ width: `${Math.round(progress(schema.fields, values) * 100)}%` }} /></div>
      )}
      <div className="card p-5 sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{schema.title || name}</h1>
            {schema.description && <p className="mt-1 text-gray-600">{schema.description}</p>}
          </div>
          {!!schema.languages?.length && (
            <select aria-label={w.language} value={lang ?? ""} onChange={(e) => setLang(e.target.value || null)} className="max-w-[9rem] flex-shrink-0 rounded-xl border border-gray-300 px-2 py-2 text-sm">
              <option value="">{schema.default_language || "—"}</option>
              {schema.languages.map((l) => <option key={l}>{l}</option>)}
            </select>
          )}
        </div>
        <Questions fields={fields} values={values} all={all} prefix="" set={(id, v) => setValues((old) => ({ ...old, [id]: typeof v === "function" ? v(old[id]) : v }))} />
        {problems.length > 0 && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-semibold">{w.fix}</p>
            <ul className="mt-1 list-inside list-disc">
              {problems.slice(0, 6).map((p) => <li key={p.path}><button type="button" className="underline" onClick={() => document.getElementById(`q-${p.path}`)?.scrollIntoView({ behavior: "smooth" })}>{p.field.label || p.field.id}</button></li>)}
            </ul>
          </div>
        )}
        {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">{error}</p>}
        <button onClick={send} disabled={state === "sending"} className="btn-primary w-full py-3.5 text-base">{state === "sending" ? w.sending : w.send}</button>
        <p className="mt-3 text-center text-xs text-gray-500">{w.draft}</p>
      </div>
    </RunnerCtx.Provider>
  );
}

/** A draft can't hold files, so it mustn't claim to: those questions come back empty. */
function withoutFiles(fields: FormField[], values: FormValues): FormValues {
  const out: FormValues = { ...values };
  for (const f of fields) {
    if (["photo", "audio", "file", "signature"].includes(f.type)) delete out[f.id];
    else if (f.type === "group" && out[f.id]) out[f.id] = withoutFiles(f.fields ?? [], out[f.id]);
    else if (f.type === "repeat" && Array.isArray(out[f.id])) out[f.id] = out[f.id].map((r: FormValues) => withoutFiles(f.fields ?? [], r));
  }
  return out;
}
