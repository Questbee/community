"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, FileText, Upload } from "lucide-react";
import api, { errorText } from "@/lib/api";
import type { FormSchema } from "@/lib/form";
import Modal from "./Modal";
import Spinner from "./Spinner";

interface Template { key: string; area: string; name: string; summary: string; based_on: string; questions: number }
interface Imported { schema: FormSchema; report: { row: number | null; question: string; message: string }[] }

const count = (fs: FormSchema["fields"]): number => fs.reduce((n, f) => n + (["note", "divider", "group", "repeat"].includes(f.type) ? 0 : 1) + count(f.fields ?? []), 0);

/** A new form: from a template, from a file made for Kobo or ODK, or blank. */
export default function NewForm({ open, onClose, projects, projectId }: { open: boolean; onClose: () => void; projects: { id: string; name: string }[]; projectId: string | null }) {
  const router = useRouter();
  const [way, setWay] = useState<"template" | "import" | "blank">("template");
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [name, setName] = useState("");
  const [project, setProject] = useState("");
  const [imported, setImported] = useState<Imported | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const target = projectId ?? (project || projects[0]?.id);

  useEffect(() => { if (open && !templates) api.get("/templates").then((r) => setTemplates(r.data)).catch(() => setTemplates([])); }, [open, templates]);
  useEffect(() => { if (!open) { setImported(null); setError(""); setName(""); } }, [open]);

  async function create(title: string, schema: FormSchema) {
    if (!target) return;
    setBusy("create"); setError("");
    try {
      const res = await api.post("/forms", { project_id: target, name: title, schema_json: { ...schema, title: schema.title || title } });
      router.push(`/forms/${res.data.id}/builder`);
    } catch (e) { setError(errorText(e, "The form couldn't be created.")); setBusy(""); }
  }
  async function fromTemplate(t: Template) {
    setBusy(t.key);
    try { await create(t.name, (await api.get(`/templates/${t.key}`)).data.schema); } catch (e) { setError(errorText(e, "Couldn't open that template.")); setBusy(""); }
  }
  async function read(file: File) {
    setBusy("read"); setError(""); setImported(null);
    try {
      let got: Imported;
      if (/\.json$/i.test(file.name)) {
        const schema = JSON.parse(await file.text());
        if (!Array.isArray(schema?.fields)) throw new SyntaxError();
        got = { schema, report: [] };
      } else {
        const body = new FormData();
        body.append("file", file);
        got = (await api.post("/xlsform/import", body)).data;
      }
      setImported(got);
      setName(got.schema.title || file.name.replace(/\.\w+$/, ""));
    } catch (e) { setError(e instanceof SyntaxError ? "That JSON file isn't a Questbee form." : errorText(e, "That file couldn't be read.")); } finally { setBusy(""); }
  }

  const tabs = [["template", "From a template"], ["import", "From Kobo or ODK"], ["blank", "Blank"]] as const;
  return (
    <Modal open={open} onClose={onClose} title="New form" wide>
      {!projects.length ? <p className="text-gray-700">Create a project on the Dashboard first: forms live inside projects.</p> : <>
        <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-gray-200">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={way === k} onClick={() => { setWay(k); setError(""); }} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${way === k ? "border-brand-500 text-gray-900" : "border-transparent text-gray-600"}`}>{l}</button>)}
        </div>
        {!projectId && projects.length > 1 && <label className="mb-4 block text-sm font-semibold">Project<select value={target} onChange={(e) => setProject(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal">{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}

        {way === "template" && (!templates ? <Spinner /> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {templates.map((t) => (
              <li key={t.key}><button disabled={!!busy} onClick={() => fromTemplate(t)} className="flex h-full w-full flex-col rounded-xl border border-gray-200 p-4 text-left hover:border-brand-400">
                <span className="text-xs text-gray-600">{t.area} · {t.questions} questions</span>
                <span className="mt-0.5 font-semibold text-gray-900">{busy === t.key ? "Creating…" : t.name}</span>
                <span className="mt-1 text-sm text-gray-600">{t.summary}</span>
              </button></li>
            ))}
          </ul>
        ))}

        {way === "import" && (!imported ? (
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 p-10 text-center hover:border-brand-400">
            {busy === "read" ? <Spinner /> : <Upload className="text-gray-500" />}
            <span className="font-semibold">Choose the form&apos;s file</span>
            <span className="max-w-md text-sm text-gray-600">In KoboToolbox: open the project, then Form, the menu, Download XLS. In ODK, use the XLSForm you uploaded. Questions, groups, rules, limits and languages come across. Nothing is saved until you say so.</span>
            <input type="file" accept=".xlsx,.json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }} />
          </label>
        ) : (
          <div className="space-y-4">
            <p className="flex items-center gap-2 font-semibold"><FileSpreadsheet size={18} className="text-moss-600" /> {count(imported.schema.fields)} questions read{imported.report.length === 0 && ", nothing to fix"}</p>
            {imported.report.length > 0 && <div className="rounded-xl bg-brand-50 p-4 text-sm"><p className="font-semibold">Look at these after creating it:</p><ul className="mt-2 max-h-52 space-y-1.5 overflow-y-auto">{imported.report.map((r, i) => <li key={i}><strong>{r.question}</strong>{r.row && <span className="text-gray-600"> (row {r.row})</span>}: {r.message}</li>)}</ul></div>}
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); create(name, imported.schema); }}>
              <label className="flex-1 text-sm font-semibold">Name<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal" /></label>
              <button className="btn-primary" disabled={!!busy}>{busy ? "Creating…" : "Create the form"}</button>
              <button type="button" className="btn-ghost" onClick={() => setImported(null)}>Another file</button>
            </form>
          </div>
        ))}

        {way === "blank" && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); create(name, { version: 1, title: name, fields: [] }); }}>
            <label className="flex-1 text-sm font-semibold">Name<input required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nest monitoring" className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal" /></label>
            <button className="btn-primary" disabled={!!busy}><FileText size={14} />{busy ? "Creating…" : "Create"}</button>
          </form>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      </>}
    </Modal>
  );
}
