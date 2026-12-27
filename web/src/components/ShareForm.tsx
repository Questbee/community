"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, ExternalLink } from "lucide-react";
import api, { errorText } from "@/lib/api";
import { copyText } from "@/lib/browser";
import { useToast } from "./Toast";

export interface PublicSettings { open?: boolean; consent?: string; thanks?: string }

/** The public link of one form: open or closed, consent text, link and QR code. */
export default function ShareForm({ form, onChange }: {
  form: { id: string; name: string; is_published: boolean; public_token: string | null; public: PublicSettings };
  onChange: (token: string, p: PublicSettings) => void;
}) {
  const { toast } = useToast();
  const [consent, setConsent] = useState(form.public.consent ?? "");
  const [thanks, setThanks] = useState(form.public.thanks ?? "");
  const [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const open = !!form.public.open, url = `${origin}/p/${form.public_token}`;
  const local = /\/\/(localhost|127\.)/.test(origin), lan = /\/\/(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)|\.local/.test(origin);
  const changed = consent !== (form.public.consent ?? "") || thanks !== (form.public.thanks ?? "");

  async function save(next: boolean) {
    setBusy(true);
    try {
      const { data } = await api.put(`/forms/${form.id}/public`, { open: next, consent, thanks });
      onChange(data.public_token, data.public);
      toast(next === open ? "Saved." : next ? "The link is open." : "The link is closed. Answers already sent are kept.");
    } catch (e) { toast(errorText(e, "Couldn't save."), "error"); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      {open && (
        <div className="flex flex-col gap-4 rounded-xl bg-gray-50 p-4 sm:flex-row sm:items-center">
          <div className="self-start rounded-lg bg-white p-2"><QRCodeSVG value={url} size={116} /></div>
          <div className="min-w-0 flex-1 text-sm">
            <p className="break-all font-mono text-gray-900">{url}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn-ghost" onClick={async () => toast((await copyText(url)) ? "Link copied." : "Select the link and copy it by hand.")}><Copy size={14} /> Copy</button>
              <a className="btn-ghost" href={url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open</a>
            </div>
            {(local || lan) && <p className="mt-2 text-brand-800">{local ? "This link only works on this computer. Open Questbee at its network address to share it." : "This link works for people on this network. To reach anyone, put the server online (see the deployment guide)."}</p>}
          </div>
        </div>
      )}
      <label className="block text-sm font-semibold text-gray-800">Consent text
        <span className="block font-normal text-gray-600">Shown first. People must agree before they see the questions. Leave empty to skip it.</span>
        <textarea rows={4} value={consent} onChange={(e) => setConsent(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal" placeholder="Who you are, what the study is for, that taking part is voluntary, what happens with the answers, whom to contact…" />
      </label>
      <label className="block text-sm font-semibold text-gray-800">Message after sending
        <input value={thanks} onChange={(e) => setThanks(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 font-normal" placeholder="Thank you! Results will be on our page in June." />
      </label>
      <div className="flex flex-wrap gap-2">
        {open ? (<>
          {changed && <button className="btn-primary" disabled={busy} onClick={() => save(true)}>Save</button>}
          <button className="btn-ghost" disabled={busy} onClick={() => save(false)}>Close the link</button>
        </>) : <button className="btn-primary" disabled={busy || !form.is_published} onClick={() => save(true)}>Open to the public</button>}
        {!form.is_published && <p className="self-center text-sm text-gray-600">Publish the form first.</p>}
      </div>
    </div>
  );
}
