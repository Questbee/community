"use client";

/** Parts of the form builder: options, limits, rule checks, translations. */

import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { FieldOption, FormField } from "@/lib/form";
import { expressionProblem } from "@/lib/relevant";

const input = "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-50";
const heading = "block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1";
interface Part { field: FormField; locked: boolean; onChange: (patch: Partial<FormField>) => void }

/** "Árbol pequeño" → arbol_pequeno. Empty when nothing Latin is left (日本語), so the caller picks a number. */
export function slug(label: string): string {
  return label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function freeCode(label: string, taken: string[], i: number): string {
  const base = slug(label) || `option_${i + 1}`;
  let code = base, n = 2;
  while (taken.includes(code)) code = `${base}_${n++}`;
  return code;
}

/** `published`: codes already used by live versions. Relabelling keeps those, so old and new answers stay the same thing. */
export function OptionsEditor({ field, locked, onChange, published }: Part & { published: Set<string> }) {
  const [codes, setCodes] = useState(false);
  const opts = field.options ?? [];
  const put = (options: FieldOption[]) => onChange({ options });
  const others = (i: number) => opts.filter((_, j) => j !== i).map((o) => o.value);
  const repeated = new Set(opts.map((o) => o.value).filter((v, i, a) => a.indexOf(v) !== i));

  function relabel(i: number, label: string) {
    const o = opts[i];
    const automatic = o.value === "" || /^option(_\d+)?$/.test(o.value) || o.value.replace(/_\d+$/, "") === slug(o.label).replace(/_\d+$/, "");
    const value = automatic && !published.has(o.value) ? freeCode(label, others(i), i) : o.value;
    put(opts.map((x, j) => (j === i ? { ...x, label, value } : x)));
  }
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className={heading}>Options</span>
        <button type="button" className="text-xs font-semibold text-gray-600 underline" onClick={() => setCodes(!codes)}>{codes ? "Hide codes" : "Show codes"}</button>
      </div>
      <div className="space-y-2">
        {opts.map((o, i) => (
          <div key={i}>
            <div className="flex items-center gap-1.5">
              <input className={input} value={o.label} disabled={locked} placeholder={`Option ${i + 1}`} onChange={(e) => relabel(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !locked) put([...opts, { value: freeCode("", opts.map((x) => x.value), opts.length), label: "" }]); }} />
              <button type="button" aria-label={`Remove ${o.label}`} disabled={locked || opts.length <= 1} onClick={() => put(opts.filter((_, j) => j !== i))} className="p-1 text-gray-500 hover:text-red-600 disabled:opacity-30"><X size={14} /></button>
            </div>
            {codes && <input aria-label={`Code of ${o.label}`} className="mt-1 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-1 font-mono text-xs" disabled={locked || published.has(o.value)} value={o.value}
              title={published.has(o.value) ? "Answers already use this code, so it stays" : "What is written in the data"} onChange={(e) => put(opts.map((x, j) => (j === i ? { ...x, value: e.target.value.replace(/\s+/g, "_") } : x)))} />}
          </div>
        ))}
      </div>
      {repeated.size > 0 && <p className="mt-1 text-xs font-medium text-red-700">Two options share the code {Array.from(repeated).join(", ")}. Give one another code, or their answers can&apos;t be told apart.</p>}
      {!locked && <button type="button" className="mt-2 flex items-center gap-1 text-sm font-semibold text-moss-700" onClick={() => put([...opts, { value: freeCode(`Option ${opts.length + 1}`, opts.map((x) => x.value), opts.length), label: `Option ${opts.length + 1}` }])}><Plus size={14} /> Add option</button>}
      {field.type === "select_one_other" && (
        <label className={`${heading} mt-4`}>Name of the open option
          <input className={`${input} mt-1 font-normal normal-case tracking-normal`} disabled={locked} value={field.other_text_label ?? ""} placeholder="Other (please specify)" onChange={(e) => onChange({ other_text_label: e.target.value || undefined })} />
        </label>
      )}
    </div>
  );
}

/** What a sensible answer looks like, and whether it's about a person. */
export function LimitsEditor({ field, locked, onChange }: Part) {
  const text = field.type === "text" || field.type === "barcode";
  const set = (k: keyof FormField) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ [k]: e.target.value === "" ? undefined : k === "min" || k === "max" ? (isNaN(+e.target.value) ? e.target.value : +e.target.value) : e.target.value });
  return (
    <>
      {field.type === "number" && (
        <div>
          <div className="grid grid-cols-3 gap-2">
            <label className={heading}>Lowest<input className={`${input} mt-1 font-normal`} type="number" step="any" disabled={locked} value={field.min ?? ""} onChange={set("min")} /></label>
            <label className={heading}>Highest<input className={`${input} mt-1 font-normal`} type="number" step="any" disabled={locked} value={field.max ?? ""} onChange={set("max")} /></label>
            <label className={heading}>Unit<input className={`${input} mt-1 font-normal normal-case`} disabled={locked} value={field.unit ?? ""} placeholder="cm" onChange={set("unit")} /></label>
          </div>
          <p className="text-xs text-gray-600">Values outside the limits are stopped while the person is still there to fix them.</p>
        </div>
      )}
      {text && (
        <details className="text-sm" open={!!field.pattern}>
          <summary className="cursor-pointer text-xs font-semibold text-gray-600">Required format</summary>
          <input aria-label="Pattern" className={`${input} mt-2 font-mono`} disabled={locked} value={field.pattern ?? ""} placeholder="[A-Z]{2}-[0-9]{3}" onChange={set("pattern")} />
          <input aria-label="Message when it doesn't match" className={`${input} mt-2`} disabled={locked} value={field.pattern_message ?? ""} placeholder="Message: Write it like AB-123" onChange={set("pattern_message")} />
          <p className="mt-1 text-xs text-gray-600">A regular expression. The example accepts AB-123.</p>
        </details>
      )}
      <label className="flex items-start gap-2 text-sm text-gray-800">
        <input type="checkbox" className="mt-0.5" disabled={locked} checked={field.personal ?? ["email", "phone", "signature", "audio"].includes(field.type)} onChange={(e) => onChange({ personal: e.target.checked })} />
        <span>Personal data<span className="block text-xs text-gray-600">Left out of public maps and of packages made to publish.</span></span>
      </label>
    </>
  );
}

function unknownName(rule: string, fields: string[]): string | null {
  const bare = rule.replace(/'[^']*'|"[^"]*"/g, " ").replace(/[a-z][a-z-]*\s*\(/gi, "(");
  const names = bare.match(/[A-Za-z_]\w*/g) ?? [];
  const lost = names.find((n) => !["and", "or", "not", "div", "mod"].includes(n.toLowerCase()) && !fields.includes(n));
  return lost ? `No question has the ID "${lost}". If it's a text, write it in quotes: '${lost}'` : null;
}

export function RuleCheck({ rule, fields }: { rule?: string; fields: string[] }) {
  const bad = rule?.trim() ? expressionProblem(rule) ?? unknownName(rule, fields) : null;
  return bad ? <p className="mt-1 text-xs font-medium text-red-700" role="alert">{bad}</p> : null;
}

export function RuleHelp() {
  return (
    <details className="mt-1 text-xs text-gray-700">
      <summary className="cursor-pointer select-none text-gray-600">What can I write?</summary>
      <ul className="mt-1.5 space-y-1 rounded-lg bg-gray-50 p-2.5">
        <li><code>age &gt;= 18 and consent = &apos;yes&apos;</code></li>
        <li><code>selected(crops, &apos;maize&apos;)</code> for questions with several answers</li>
        <li><code>not(ph = &apos;&apos;)</code> once pH is answered</li>
        <li><code>round(weight / (height * height), 1)</code></li>
        <li><code>if(count &gt; 0, total / count, 0)</code></li>
        <li><code>coalesce(measured, estimated)</code> the first one answered</li>
        <li>Also <code>min</code> <code>max</code> <code>abs</code> <code>count-selected</code> <code>string-length</code></li>
      </ul>
      <p className="mt-1.5">Choices are compared by code. An unanswered number isn&apos;t zero: the result stays empty.</p>
    </details>
  );
}

const COMMON = ["Español (es)", "Français (fr)", "Português (pt)", "Kiswahili (sw)", "العربية (ar)", "हिन्दी (hi)", "Bahasa Indonesia (id)", "中文 (zh)", "Runa Simi (qu)", "Maya K'iche' (quc)"];

/** Which languages the form speaks, and how much of each is written. */
export function LanguagesPanel({ fields, languages, main, locked, onChange }: {
  fields: FormField[]; languages: string[]; main: string; locked: boolean; onChange: (p: { languages?: string[]; default_language?: string }) => void;
}) {
  const [name, setName] = useState("");
  const all: FormField[] = [];
  const walk = (fs: FormField[]) => fs.forEach((f) => { if (f.type !== "divider" && f.type !== "hidden" && (f.label || f.body)) all.push(f); walk(f.fields ?? []); });
  walk(fields);
  const add = () => { const n = name.trim(); if (n && n !== main && !languages.includes(n)) onChange({ languages: [...languages, n] }); setName(""); };
  return (
    <div className="space-y-4 overflow-y-auto p-3 text-sm">
      <label className={heading}>Main language<input className={`${input} mt-1 font-normal normal-case tracking-normal`} disabled={locked} value={main} placeholder="English (en)" onChange={(e) => onChange({ default_language: e.target.value || undefined })} /></label>
      <div>
        <span className={heading}>Also in</span>
        {languages.length === 0 && <p className="text-xs text-gray-600">People can choose the language when they answer. Codes and data stay the same in all of them.</p>}
        <ul className="space-y-2">
          {languages.map((l) => {
            const done = all.filter((f) => f.translations?.[l]?.label || f.translations?.[l]?.body).length;
            return <li key={l} className="rounded-lg border border-gray-200 p-2"><div className="flex justify-between gap-1"><span className="font-semibold">{l}</span>{!locked && <button aria-label={`Remove ${l}`} onClick={() => onChange({ languages: languages.filter((x) => x !== l) })} className="text-gray-500 hover:text-red-600"><X size={13} /></button>}</div><p className={`text-xs ${done < all.length ? "text-brand-800" : "text-moss-700"}`}>{done} of {all.length} questions written</p></li>;
          })}
        </ul>
        {!locked && <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); add(); }}><input list="qb-langs" aria-label="New language" className={input} value={name} placeholder="Español (es)" onChange={(e) => setName(e.target.value)} /><datalist id="qb-langs">{COMMON.map((c) => <option key={c} value={c} />)}</datalist><button className="btn-ghost w-full justify-center" disabled={!name.trim()}><Plus size={13} /> Add language</button></form>}
      </div>
      {languages.length > 0 && <p className="text-xs text-gray-600">Choose a question, then write its translations on the right.</p>}
    </div>
  );
}

export function TranslationsEditor({ field, locked, onChange, languages }: Part & { languages: string[] }) {
  if (!languages.length) return null;
  const word = (l: string, k: "label" | "hint" | "body", v: string) => onChange({ translations: { ...field.translations, [l]: { ...field.translations?.[l], [k]: v || undefined } } });
  const option = (i: number, l: string, v: string) => onChange({ options: field.options!.map((o, j) => (j === i ? { ...o, translations: { ...o.translations, [l]: v } } : o)) });
  return (
    <div className="space-y-3 border-t border-gray-200 pt-4">
      {languages.map((l) => (
        <fieldset key={l} className="space-y-2">
          <legend className="text-xs font-bold text-gray-800">{l}</legend>
          <input aria-label={`Question in ${l}`} className={input} disabled={locked} placeholder={field.label || "Question"} value={field.translations?.[l]?.label ?? ""} onChange={(e) => word(l, "label", e.target.value)} />
          {field.hint && <input aria-label={`Hint in ${l}`} className={input} disabled={locked} placeholder={field.hint} value={field.translations?.[l]?.hint ?? ""} onChange={(e) => word(l, "hint", e.target.value)} />}
          {field.type === "note" && <textarea aria-label={`Text in ${l}`} rows={3} className={input} disabled={locked} placeholder={field.body} value={field.translations?.[l]?.body ?? ""} onChange={(e) => word(l, "body", e.target.value)} />}
          {field.options?.map((o, i) => <div key={i} className="pl-3"><input aria-label={`${o.label} in ${l}`} className={input} disabled={locked} placeholder={o.label} value={o.translations?.[l] ?? ""} onChange={(e) => option(i, l, e.target.value)} /></div>)}
        </fieldset>
      ))}
    </div>
  );
}
