"use client";

import { useEffect, useState } from "react";
import { Key, Plus } from "lucide-react";
import NavSidebar from "@/components/NavSidebar";
import Modal from "@/components/Modal";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api from "@/lib/api";
import { copyText } from "@/lib/browser";

interface ApiKey {
  id: string;
  scopes: string[];
  revoked: boolean;
  created_at: string;
  expires_at: string | null;
}

export default function ApiKeysPage() {
  const { toast } = useToast();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [canSend, setCanSend] = useState(true);
  const [canRead, setCanRead] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  async function loadKeys() {
    setLoading(true);
    try {
      const res = await api.get("/api-keys/");
      setKeys(res.data);
    } catch (e: any) {
      if (e?.response?.status === 403) {
        setError("API Keys management is only available to admins.");
      } else {
        setError("Failed to load API keys.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadKeys(); }, []);

  async function handleCreate() {
    setChoosing(false);
    setCreating(true);
    setNewKey(null);
    try {
      const res = await api.post("/api-keys/", { scopes: [...(canSend ? ["headless:submit"] : []), ...(canRead ? ["data:read"] : [])] });
      setNewKey(res.data.key);
      toast("API key created.");
      await loadKeys();
    } catch {
      setError("Failed to create API key.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setRevokeError(null);
    try {
      await api.delete(`/api-keys/${revokeTarget.id}`);
      toast("API key revoked.");
      setRevokeTarget(null);
      await loadKeys();
    } catch {
      setRevokeError("Failed to revoke key.");
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="qb-shell">
      <NavSidebar />
      <main className="qb-main max-w-3xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-start gap-3">
            <span className="p-2 bg-brand-100 rounded-xl flex-shrink-0 mt-0.5">
              <Key size={20} className="text-brand-700" />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">API Keys</h1>
              <p className="text-sm text-gray-500 mt-1">
                For sensors and programs that send answers, and for R or Python scripts that read them.
              </p>
            </div>
          </div>
          <button
            onClick={() => setChoosing(true)}
            disabled={creating || !!error}
            className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors flex-shrink-0"
          >
            <Plus size={15} strokeWidth={2.5} />
            {creating ? "Creating…" : "New API Key"}
          </button>
        </div>

        {error && (
          <div className="mb-4 bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm">
            {error}
          </div>
        )}

        {/* Newly created key — show once */}
        {newKey && (
          <div className="mb-6 bg-amber-50 border border-amber-300 rounded-lg p-4">
            <p className="text-sm font-semibold text-amber-800 mb-2">
              Save this key — it will not be shown again.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-xs bg-white border border-amber-200 rounded px-3 py-2 break-all text-gray-800">
                {newKey}
              </code>
              <button
                onClick={() => { copyText(newKey).then((ok) => toast(ok ? "Copied." : "Select the key and copy it by hand.")); }}
                className="px-3 py-2 text-xs bg-amber-100 hover:bg-amber-200 text-amber-800 rounded font-medium transition-colors"
              >
                Copy
              </button>
            </div>
            <p className="text-xs text-amber-700 mt-2">
              Include it in requests as: <code className="font-mono">X-API-Key: {newKey.slice(0, 8)}…</code>
            </p>
          </div>
        )}

        {/* Key list */}
        {loading ? (
          <div className="flex justify-center mt-12"><Spinner /></div>
        ) : keys.length === 0 ? (
          <div className="text-center text-gray-400 mt-12">
            <Key size={40} className="mx-auto mb-3 text-gray-300" />
            <p className="text-base font-medium text-gray-500">No API keys yet</p>
            <p className="text-sm mt-1">Create one to start submitting data programmatically.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {keys.map((k) => (
              <div
                key={k.id}
                className={`bg-white border rounded-xl px-5 py-4 flex items-center justify-between ${k.revoked ? "opacity-50 border-gray-200" : "border-gray-200"}`}
              >
                <div>
                  <p className="text-sm font-mono text-gray-700">{k.id.slice(0, 8)}…</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Created {new Date(k.created_at).toLocaleDateString()}
                    {k.expires_at && ` · Expires ${new Date(k.expires_at).toLocaleDateString()}`}
                  </p>
                  <p className="mt-1 text-xs text-gray-700">{[(!k.scopes.includes("data:read") || k.scopes.includes("headless:submit")) && "sends answers", k.scopes.includes("data:read") && "reads answers"].filter(Boolean).join(", ")}</p>
                </div>
                <div className="flex items-center gap-3">
                  {k.revoked ? (
                    <span className="text-xs px-2 py-1 bg-red-100 text-red-600 rounded-full font-medium">Revoked</span>
                  ) : (
                    <>
                      <span className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded-full font-medium">Active</span>
                      <button
                        onClick={() => { setRevokeTarget(k); setRevokeError(null); }}
                        className="text-sm text-red-500 hover:text-red-700 font-medium"
                      >
                        Revoke
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Usage example */}
        <div className="mt-8 bg-gray-900 rounded-xl p-5 text-xs font-mono text-gray-300">
          <p className="text-gray-500 mb-2"># Submit a form response via API key</p>
          <p>curl -X POST {"{API_URL}"}/api/v1/headless/submit \</p>
          <p className="ml-4">-H &quot;X-API-Key: YOUR_KEY&quot; \</p>
          <p className="ml-4">-H &quot;Content-Type: application/json&quot; \</p>
          <p className="ml-4">-d {"'"}{"{"}&quot;form_id&quot;: &quot;...&quot;, &quot;data_json&quot;: {"{"}&quot;field_id&quot;: &quot;value&quot;{"}"}{"}"}{"'"}</p>
        </div>
      </main>

      <Modal open={choosing} onClose={() => setChoosing(false)} title="New API key">
        <div className="space-y-3">
          <label className="flex gap-3 rounded-xl border border-gray-200 p-3 text-sm"><input type="checkbox" checked={canSend} onChange={(e) => setCanSend(e.target.checked)} /><span><strong>Send answers</strong><span className="block text-gray-600">For sensors, scripts and other systems.</span></span></label>
          <label className="flex gap-3 rounded-xl border border-gray-200 p-3 text-sm"><input type="checkbox" checked={canRead} onChange={(e) => setCanRead(e.target.checked)} /><span><strong>Read answers</strong><span className="block text-gray-600">Whoever holds it can download every answer in your workspace, personal ones included.</span></span></label>
          <button className="btn-primary" disabled={creating || (!canSend && !canRead)} onClick={handleCreate}>Create key</button>
        </div>
      </Modal>

      {/* Revoke confirmation modal */}
      <Modal
        open={!!revokeTarget}
        onClose={() => { setRevokeTarget(null); setRevokeError(null); }}
        title="Revoke API key?"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            Revoke key <code className="font-mono text-xs bg-gray-100 px-1 py-0.5 rounded">{revokeTarget?.id.slice(0, 8)}…</code>? Any system using it will immediately lose access.
          </p>
          {revokeError && <p className="text-sm text-red-600">{revokeError}</p>}
          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => { setRevokeTarget(null); setRevokeError(null); }}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={revoking}
              onClick={handleRevoke}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg disabled:opacity-40"
            >
              {revoking ? "Revoking…" : "Revoke"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
