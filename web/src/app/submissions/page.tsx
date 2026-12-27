"use client";

import { useCallback, useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Inbox, Download, ChevronRight, BarChart3 } from "lucide-react";
import ExportPanel from "@/components/ExportPanel";
import Modal from "@/components/Modal";
import RecordPanel from "@/components/RecordPanel";
import NavSidebar from "@/components/NavSidebar";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api, { errorText } from "@/lib/api";
import { STATUS } from "@/lib/study";

interface Submission {
  id: string;
  form_version_id: string;
  local_uuid: string | null;
  data_json: Record<string, unknown>;
  collected_at: string | null;
  submitted_at: string;
  submitted_by_email?: string | null;
  form_name?: string;
  review_status: string;
}

function SubmissionsContent() {
  const searchParams = useSearchParams();
  const formId = searchParams.get("form_id");
  const { toast } = useToast();

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormId, setExportFormId] = useState(formId ?? "");
  const [status, setStatus] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [staff, setStaff] = useState(false);
  const [allForms, setAllForms] = useState<{ id: string; name: string }[]>([]);

  const PER_PAGE = 50;
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const router = useRouter();

  const fetchPage = useCallback(
    (n: number) => {
      const q = new URLSearchParams({ page: String(n), per_page: String(PER_PAGE) });
      if (formId) q.set("form_id", formId);
      if (status) q.set("status", status);
      return api.get(`/submissions?${q.toString()}`);
    },
    [formId, status],
  );

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPage(1);
      setSubmissions(res.data);
      setPicked(new Set());
      setPage(1);
      setHasMore(res.data.length === PER_PAGE);
    } catch {
      setError("Couldn't load submissions. Check that the server is running, then reload.");
    } finally {
      setLoading(false);
    }
  }, [fetchPage]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const res = await fetchPage(page + 1);
      setSubmissions((prev) => [...prev, ...res.data]);
      setPage(page + 1);
      setHasMore(res.data.length === PER_PAGE);
    } catch {
      toast("Couldn't load more submissions.", "error");
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  useEffect(() => {
    api.get("/auth/me").then((r) => setStaff(["admin", "manager"].includes(r.data.role))).catch(() => {});
    api.get("/forms").then((res) => setAllForms(res.data)).catch(() => {});
    api.get("/submissions/summary")
      .then((res) => setCounts(Object.fromEntries(res.data.forms.map((f: { form_id: string; count: number }) => [f.form_id, f.count]))))
      .catch(() => {});
  }, []);

  const total = formId ? counts[formId] : Object.values(counts).reduce((a, b) => a + b, 0);

  async function mark(ids: string[], next: string) {
    try {
      const { data } = await api.post("/submissions/review", { ids, status: next });
      const apply = (m: Record<string, string>) => setSubmissions((list) => list.map((s) => (m[s.id] ? { ...s, review_status: m[s.id] } : s)));
      apply(Object.fromEntries(ids.map((i) => [i, next])));
      setPicked(new Set());
      toast(`${data.updated} record${data.updated === 1 ? "" : "s"} marked ${STATUS[next].label.toLowerCase()}.`, "success", {
        label: "Undo",
        run: async () => {
          const old: Record<string, string> = Object.fromEntries(data.before.map((b: { id: string; status: string }) => [b.id, b.status]));
          for (const s of Array.from(new Set(Object.values(old)))) {
            await api.post("/submissions/review", { ids: Object.keys(old).filter((k) => old[k] === s), status: s });
          }
          apply(old);
        },
      });
    } catch (e) { toast(errorText(e, "Couldn't save that."), "error"); }
  }

  return (
    <div className="qb-shell">
      <NavSidebar />

      <div className="flex-1 flex overflow-hidden">
        {/* Main table */}
        <main className="qb-main overflow-y-auto">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Answers from the field</p>
              <h1 className="mt-1 font-display text-[28px] font-bold text-gray-900">Submissions</h1>
              <p className="text-sm text-gray-500">
                {total !== undefined ? <><span className="font-semibold text-gray-700">{total}</span> answer{total === 1 ? "" : "s"}{formId ? " for this form" : " across all forms"}. </> : null}
                Click one to see everything that was filled in.
              </p>
            </div>
            <div className="flex gap-2">
              {staff && formId && <Link href={`/forms/${formId}/results`} className="btn-ghost"><BarChart3 size={14} /> Results</Link>}
              {staff && <button onClick={() => { setExportFormId(formId ?? ""); setExportOpen(true); }} className="btn-primary"><Download size={14} /> Export</button>}
            </div>
          </div>

          {allForms.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter by form">
              <button role="tab" aria-selected={!formId} onClick={() => router.push("/submissions")}
                className={`chip border ${!formId ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-brand-400"}`}>
                All forms
              </button>
              {allForms.map((f) => (
                <button key={f.id} role="tab" aria-selected={formId === f.id} onClick={() => router.push(`/submissions?form_id=${f.id}`)}
                  className={`chip border ${formId === f.id ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-brand-400"}`}>
                  {f.name} <span className={formId === f.id ? "text-white/70" : "text-gray-400"}>{counts[f.id] ?? 0}</span>
                </button>
              ))}
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-2">
            {["", ...Object.keys(STATUS)].map((k) => (
              <button key={k} aria-pressed={status === k} onClick={() => setStatus(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === k ? "bg-gray-200 text-gray-900" : "text-gray-600 hover:bg-gray-100"}`}>{k ? STATUS[k].label : "Any status"}</button>
            ))}
            {picked.size > 0 && (
              <div className="ml-auto flex items-center gap-2 text-sm">
                <span className="font-semibold">{picked.size} chosen</span>
                <button className="btn-ghost" onClick={() => mark(Array.from(picked), "approved")}>Approve</button>
                <button className="btn-ghost" onClick={() => mark(Array.from(picked), "flagged")}>Flag</button>
                <button className="btn-ghost" onClick={() => mark(Array.from(picked), "rejected")}>Reject</button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          ) : error ? (
            <div className="text-red-600 text-sm">{error}</div>
          ) : submissions.length === 0 ? (
            <div className="text-center py-20 text-gray-400">
              <Inbox size={44} className="mx-auto mb-3 text-gray-300" />
              <p className="text-base font-medium text-gray-600">{status ? `Nothing marked ${STATUS[status].label.toLowerCase()}.` : "No answers yet."}</p>
              <p className="text-sm mt-1">Answers appear here when a phone syncs, or when someone fills a form on the web.</p>
            </div>
          ) : (
            <>
            <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    {staff && <th className="w-8 px-4 py-3"><input type="checkbox" aria-label="Choose all shown" checked={picked.size > 0 && picked.size === submissions.length} onChange={(e) => setPicked(new Set(e.target.checked ? submissions.map((s) => s.id) : []))} className="accent-moss-600" /></th>}
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Form</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Collected</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Synced</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">By</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                    <th className="px-4 py-3 w-8" />
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((sub) => (
                    <tr
                      key={sub.id}
                      onClick={() => setSelectedId(sub.id)}
                      className={`border-b border-gray-100 cursor-pointer hover:bg-gray-50 transition-colors ${
                        selectedId === sub.id ? "bg-brand-50" : ""
                      }`}
                    >
                      {staff && <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Choose this record" checked={picked.has(sub.id)} onChange={() => setPicked((p) => { const n = new Set(p); if (!n.delete(sub.id)) n.add(sub.id); return n; })} className="accent-moss-600" /></td>}
                      <td className="px-4 py-3 text-gray-900 font-semibold">
                        {sub.form_name ?? <span className="text-gray-400 font-mono text-xs">{sub.id.slice(0, 8)}</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {sub.collected_at ? new Date(sub.collected_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—"}
                      </td>
                      <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                        {new Date(sub.submitted_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{sub.submitted_by_email ?? "—"}</td>
                      <td className="px-4 py-3"><span className={`chip ${STATUS[sub.review_status]?.chip ?? ""}`}>{STATUS[sub.review_status]?.label ?? sub.review_status}</span></td>
                      <td className="px-4 py-3 text-gray-300">
                        <ChevronRight size={14} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
              <span>Showing {submissions.length}{total !== undefined && !status ? ` of ${total}` : ""}</span>
              {hasMore && (
                <button onClick={loadMore} disabled={loadingMore} className="btn-ghost">
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              )}
            </div>
            </>
          )}
        </main>

      </div>
      {selectedId && <RecordPanel id={selectedId} onClose={() => setSelectedId(null)} onChanged={(s) => s && setSubmissions((l) => l.map((x) => (x.id === selectedId ? { ...x, review_status: s } : x)))} />}
      <Modal open={exportOpen} onClose={() => setExportOpen(false)} title="Export" wide>
        {!formId && (
          <select aria-label="Form" value={exportFormId} onChange={(e) => setExportFormId(e.target.value)} className="mb-5 w-full rounded-xl border border-gray-300 px-3 py-2">
            <option value="">Choose a form</option>{allForms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        {(formId || exportFormId) && <ExportPanel formId={formId || exportFormId} />}
      </Modal>
    </div>
  );
}

export default function SubmissionsPage() {
  return (
    <Suspense>
      <SubmissionsContent />
    </Suspense>
  );
}
