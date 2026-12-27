/**
 * What a form does with answers, apart from how it looks: defaults, skip logic,
 * calculations, checks, languages. Used by the web form and the phone app.
 */
import { calculate, evaluateRelevant, FormValues, toNumber } from "./relevant";

export interface FieldOption { value: string; label: string; translations?: Record<string, string> }

export interface FormField {
  id: string;
  type: string;
  label?: string;
  hint?: string;
  body?: string;
  required?: boolean;
  relevant?: string;
  read_only?: boolean;
  default?: any;
  options?: FieldOption[];
  expression?: string;
  fields?: FormField[];
  collapsible?: boolean;
  button_label?: string;
  min_count?: number;
  max_count?: number;
  other_text_label?: string;
  max_photos?: number;
  allow_gallery?: boolean;
  max_duration_seconds?: number;
  allowed_types?: any;
  auto_capture?: boolean;
  capture_interval_seconds?: number;
  allow_pause?: boolean;
  allow_manual_entry?: boolean;
  date_format?: string;
  min?: number | string;
  max?: number | string;
  unit?: string;
  pattern?: string;
  pattern_message?: string;
  personal?: boolean;
  translations?: Record<string, { label?: string; hint?: string; body?: string }>;
}

export interface FormSchema {
  version: number;
  title?: string;
  description?: string;
  settings?: { show_progress_bar?: boolean };
  languages?: string[];
  default_language?: string;
  fields: FormField[];
}

export const OTHER = "__other__";
const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The form in another language; anything not translated stays as written. */
export function translate(fields: FormField[], lang: string | null): FormField[] {
  if (!lang) return fields;
  return fields.map((f) => {
    const t = f.translations?.[lang] ?? {};
    return {
      ...f, label: t.label || f.label, hint: t.hint || f.hint, body: t.body || f.body,
      options: f.options?.map((o) => ({ ...o, label: o.translations?.[lang] || o.label })),
      fields: f.fields && translate(f.fields, lang),
    };
  });
}

/** Starting values, nested the way answers are stored. */
export function defaults(fields: FormField[]): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    if (f.type === "group") {
      const inner = defaults(f.fields ?? []);
      if (Object.keys(inner).length) out[f.id] = inner;
    } else if (f.type === "timestamp") {
      out[f.id] = new Date().toISOString();
    } else if (f.default !== undefined && f.default !== null && f.type !== "repeat") {
      out[f.id] = f.default === "today" ? localDate() : f.default === "now"
        ? (f.type === "time" ? localTime() : `${localDate()}T${localTime()}`) : f.default;
    }
  }
  return out;
}

/** Every answer by id, whatever group it's in, plus calculated values. This is what rules see. */
export function scope(fields: FormField[], values: FormValues, outer: FormValues = {}): FormValues {
  const out: FormValues = { ...outer };
  const calculated: FormField[] = [];
  const walk = (fs: FormField[], vals: FormValues) => {
    for (const f of fs) {
      if (f.type === "group") walk(f.fields ?? [], vals?.[f.id] ?? {});
      else if (f.type === "calculated") calculated.push(f);
      else if (vals?.[f.id] !== undefined) out[f.id] = vals[f.id];
    }
  };
  walk(fields, values);
  // A calculation may use another one further down; a few passes settle any sensible chain.
  for (let pass = 0; pass < Math.min(calculated.length, 5); pass++) {
    for (const f of calculated) out[f.id] = calculate(f.expression, out);
  }
  return out;
}

export function isBlank(v: any): boolean {
  if (v && typeof v === "object" && !Array.isArray(v) && "choice" in v) {
    return !v.choice || (v.choice === OTHER && !String(v.other ?? "").trim());
  }
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

/** The record to send: hidden questions left out, calculations filled in, numbers as numbers. */
export function buildAnswers(fields: FormField[], values: FormValues, all = scope(fields, values)): FormValues {
  const data: FormValues = {};
  for (const f of fields) {
    if (f.type === "note" || f.type === "divider" || !evaluateRelevant(f.relevant, all)) continue;
    const v = values?.[f.id];
    if (f.type === "calculated") data[f.id] = all[f.id] ?? null;
    else if (f.type === "hidden") data[f.id] = v ?? f.default ?? null;
    else if (f.type === "group") data[f.id] = buildAnswers(f.fields ?? [], v ?? {}, all);
    else if (f.type === "repeat") {
      data[f.id] = (Array.isArray(v) ? v : []).map((row) => buildAnswers(f.fields ?? [], row, scope(f.fields ?? [], row, all)));
    } else if (f.type === "number") data[f.id] = isBlank(v) ? null : toNumber(v) ?? v;
    else data[f.id] = isBlank(v) ? null : v;
  }
  return data;
}

export interface Problem { path: string; field: FormField; message: string }

export interface Messages {
  needed: string; number: string; low: string; high: string; email: string; format: string; atLeast: string;
}
export const EN: Messages = {
  needed: "This one is needed", number: "Write a number, like 12.5", low: "The lowest value allowed is", high: "The highest value allowed is",
  email: "That doesn't look like an email address", format: "That isn't in the expected format", atLeast: "Add at least",
};

/** One answer's problem in words, or null. */
export function checkValue(f: FormField, v: any, m: Messages = EN): string | null {
  if (isBlank(v)) return f.required ? m.needed : null;
  if (f.type === "number") {
    const n = toNumber(v), lo = toNumber(f.min), hi = toNumber(f.max), unit = f.unit ? ` ${f.unit}` : "";
    if (n === null) return m.number;
    if (lo !== null && n < lo) return `${m.low} ${lo}${unit}`;
    if (hi !== null && n > hi) return `${m.high} ${hi}${unit}`;
  }
  if (f.type === "email" && !/^\S+@\S+\.\S+$/.test(String(v))) return m.email;
  if ((f.type === "text" || f.type === "barcode") && f.pattern) {
    try {
      if (!new RegExp(`^(?:${f.pattern})$`).test(String(v))) return f.pattern_message || m.format;
    } catch { /* the pattern itself is broken: don't block the person answering */ }
  }
  return null;
}

/** Everything that stops the form from being sent. `path` is the place on the page: "group.id" or "repeat.0.id". */
export function findProblems(fields: FormField[], values: FormValues, all = scope(fields, values), prefix = "", m: Messages = EN): Problem[] {
  const out: Problem[] = [];
  for (const f of fields) {
    if (f.type === "calculated" || f.type === "hidden" || f.type === "note" || f.type === "divider") continue;
    if (!evaluateRelevant(f.relevant, all)) continue;
    const path = prefix + f.id, v = values?.[f.id];
    if (f.type === "group") out.push(...findProblems(f.fields ?? [], v ?? {}, all, `${path}.`, m));
    else if (f.type === "repeat") {
      const rows: FormValues[] = Array.isArray(v) ? v : [];
      const low = f.min_count || (f.required ? 1 : 0);
      if (rows.length < low) out.push({ path, field: f, message: `${m.atLeast} ${low}` });
      rows.forEach((row, i) => out.push(...findProblems(f.fields ?? [], row, scope(f.fields ?? [], row, all), `${path}.${i}.`, m)));
    } else {
      const message = checkValue(f, v, m);
      if (message) out.push({ path, field: f, message });
    }
  }
  return out;
}

/** How far along the required questions are, from 0 to 1. */
export function progress(fields: FormField[], values: FormValues): number {
  let need = 0, have = 0;
  const all = scope(fields, values);
  const walk = (fs: FormField[], vals: FormValues) => {
    for (const f of fs) {
      if (!evaluateRelevant(f.relevant, all)) continue;
      if (f.type === "group") walk(f.fields ?? [], vals?.[f.id] ?? {});
      else if (f.required && f.type !== "calculated" && f.type !== "repeat") { need++; if (!isBlank(vals?.[f.id])) have++; }
    }
  };
  walk(fields, values);
  return need ? have / need : 1;
}

/** A "select one + other" answer, in any shape clients have used. */
export function splitOther(v: any): { value: string; other: string } {
  if (v && typeof v === "object") return { value: v.choice ?? v.selection ?? "", other: v.other ?? v.other_text ?? "" };
  return { value: v ?? "", other: "" };
}
