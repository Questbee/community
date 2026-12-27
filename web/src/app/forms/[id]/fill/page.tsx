"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import FormRunner, { Attachment } from "@/components/FormRunner";
import Spinner from "@/components/Spinner";
import api, { errorText } from "@/lib/api";
import type { FormSchema } from "@/lib/form";

/** Fill in a published form while signed in. */
export default function FillPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [form, setForm] = useState<{ name: string; version: string; schema: FormSchema } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get(`/forms/${id}`)
      .then(({ data }) => {
        if (!data.published_schema) setError("This form isn't published yet. Publish it in the builder first.");
        else setForm({ name: data.name, version: data.current_version_id, schema: data.published_schema });
      })
      .catch((e) => setError(errorText(e, "This form couldn't be opened.")));
  }, [id]);

  async function upload(submission: string, files: Attachment[]): Promise<Attachment[]> {
    const left: Attachment[] = [];
    for (const a of files) {
      const body = new FormData();
      body.append("submission_id", submission);
      body.append("field_name", a.field);
      body.append("file", a.file, a.file.name);
      await api.post("/media/attach", body).catch(() => left.push(a));
    }
    return left;
  }

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <button onClick={() => router.push("/forms")} className="mb-4 flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"><ArrowLeft size={16} /> Forms</button>
        {error ? <p className="card p-8 text-center text-gray-700">{error}</p> : !form ? <div className="flex justify-center py-20"><Spinner /></div> : (
          <FormRunner name={form.name} schema={form.schema} draftKey={`qb.draft.${id}.${form.version}`}
            onSend={async (data, files, local_uuid, started_at) => {
              const res = await api.post("/submissions/", { form_version_id: form.version, local_uuid, data_json: data, started_at, collected_at: new Date().toISOString() });
              return { left: await upload(res.data.id, files), retry: (l) => upload(res.data.id, l) };
            }} />
        )}
      </div>
    </main>
  );
}
