"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import axios from "axios";
import FormRunner, { Attachment } from "@/components/FormRunner";
import Spinner from "@/components/Spinner";
import { errorText, resolveApiUrl } from "@/lib/api";
import type { FormSchema } from "@/lib/form";
import { wordsFor } from "@/lib/words";

interface PublicForm {
  name: string; version_id: string; schema_json: FormSchema; consent: string; thanks: string;
  study: { title: string; summary: string; authors: { name: string; affiliation: string }[]; ethics: string; contact: string; slug: string | null };
}

/** An open form: anyone with the link can answer, without an account or an app. */
export default function PublicFormPage() {
  const { token } = useParams<{ token: string }>();
  const [form, setForm] = useState<PublicForm | null>(null);
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [ticked, setTicked] = useState(false);
  const base = `${resolveApiUrl()}/public`;

  useEffect(() => {
    // Plain axios: the shared client would send a stranger to the sign-in page.
    axios.get(`${resolveApiUrl()}/public/forms/${token}`).then((r) => setForm(r.data)).catch((e) => setError(errorText(e, "This form couldn't be opened.")));
  }, [token]);

  if (error || !form) {
    return (
      <main className="grid min-h-screen place-items-center bg-gray-50 px-4">
        {error ? <div className="card max-w-md p-8 text-center"><h1 className="text-xl font-bold">{wordsFor(null).closed}</h1><p className="mt-2 text-gray-600">{error}</p></div> : <Spinner />}
      </main>
    );
  }

  const w = wordsFor(form.schema_json.languages?.length ? null : form.schema_json.default_language);
  const { study } = form;
  async function upload(receipt: string, files: Attachment[]) {
    const left: Attachment[] = [];
    for (const a of files) {
      const body = new FormData();
      body.append("receipt", receipt);
      body.append("field_name", a.field);
      body.append("file", a.file, a.file.name);
      await axios.post(`${base}/media`, body).catch(() => left.push(a));
    }
    return left;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="stage px-4 pb-20 pt-7 text-white">
        <div className="mx-auto max-w-2xl">
          <p className="font-display text-lg font-bold">{study.title}</p>
          <p className="mt-0.5 text-sm text-moss-100/80">{study.authors.map((a) => [a.name, a.affiliation].filter(Boolean).join(", ")).join(" · ")}</p>
        </div>
      </header>
      <main className="mx-auto -mt-14 max-w-2xl px-4 pb-10">
        {form.consent && !agreed ? (
          <div className="card rise p-5 sm:p-8">
            <h1 className="text-2xl font-bold">{w.before}</h1>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-gray-800">{form.consent}</p>
            {(study.ethics || study.contact) && <p className="mt-4 text-sm text-gray-600">{[study.ethics, study.contact].filter(Boolean).join(" · ")}</p>}
            <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-gray-300 p-4 text-[15px] font-semibold">
              <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 h-5 w-5 accent-moss-600" />{w.agree}
            </label>
            <button className="btn-primary mt-4 w-full py-3.5 text-base" disabled={!ticked} onClick={() => setAgreed(true)}>OK</button>
          </div>
        ) : (
          <FormRunner name={form.name} schema={form.schema_json} draftKey={`qb.public.${token}.${form.version_id}`} thanks={form.thanks}
            onSend={async (data, files, local_uuid, started_at) => {
              const { data: out } = await axios.post(`${base}/forms/${token}/submit`, { version_id: form.version_id, local_uuid, data_json: data, started_at, consent: agreed });
              return { left: await upload(out.receipt, files), retry: (l) => upload(out.receipt, l) };
            }} />
        )}
        <p className="mt-6 text-center text-xs text-gray-500">
          {study.slug && <><a className="font-semibold underline" href={`/s/${study.slug}`}>{study.title}</a> · </>}Questbee
        </p>
      </main>
    </div>
  );
}
