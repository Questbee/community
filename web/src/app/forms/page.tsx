"use client";

import { useCallback, useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FileText, Plus, ArrowLeft, Trash2, Inbox, PenLine, FolderOpen } from "lucide-react";
import NavSidebar from "@/components/NavSidebar";
import Modal from "@/components/Modal";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api from "@/lib/api";

interface Form {
  id: string;
  name: string;
  project_id: string;
  current_version_id: string | null;
  is_published: boolean;
  version_num: number | null;
}

function FormsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = searchParams.get("project_id");
  const { toast } = useToast();

  const [forms, setForms] = useState<Form[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Form | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [newProject, setNewProject] = useState<string>("");
  const [stats, setStats] = useState<Record<string, { count: number; last: string | null }>>({});

  const loadForms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = projectId ? `/forms?project_id=${projectId}` : "/forms";
      const res = await api.get(url);
      setForms(res.data);
    } catch {
      setError("Failed to load forms.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadForms();
    api.get("/auth/me").then((res) => setIsAdmin(res.data.role === "admin")).catch(() => {});
    api.get("/projects")
      .then((res) => {
        setProjects(res.data);
        const p = res.data.find((proj: { id: string; name: string }) => proj.id === projectId);
        if (p) setProjectName(p.name);
        setNewProject(projectId ?? res.data[0]?.id ?? "");
      })
      .catch(() => {});
    api.get("/submissions/summary")
      .then((res) => {
        const m: Record<string, { count: number; last: string | null }> = {};
        for (const f of res.data.forms) m[f.form_id] = { count: f.count, last: f.last_submitted_at };
        setStats(m);
      })
      .catch(() => {});
  }, [loadForms, projectId]);

  async function handleDeleteForm() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/forms/${deleteTarget.id}`);
      setForms((prev) => prev.filter((f) => f.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteConfirm("");
      toast("Form deleted.");
    } catch {
      // keep modal open
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateForm(e: React.FormEvent) {
    e.preventDefault();
    const target = projectId ?? newProject;
    if (!target) return;
    setCreating(true);
    try {
      const res = await api.post("/forms", {
        project_id: target,
        name: newName,
        schema_json: { version: 1, title: newName, fields: [] },
      });
      setModalOpen(false);
      setNewName("");
      router.push(`/forms/${res.data.id}/builder`);
    } catch {
      // keep modal open
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="qb-shell">
      <NavSidebar />

      <main className="qb-main">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            {projectId && (
              <button onClick={() => router.push("/forms")} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="All forms" aria-label="All forms">
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <p className="eyebrow">{projectId && projectName ? <>Project · {projectName}</> : "All projects"}</p>
              <h1 className="mt-1 font-display text-[28px] font-bold text-gray-900">Forms</h1>
              <p className="text-sm text-gray-500">Click a form to edit its questions. Phones only see published forms.</p>
            </div>
          </div>
          <button onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus size={15} strokeWidth={2.5} /> New form
          </button>
        </div>

        {!projectId && projects.length > 1 && (
          <div className="mb-5 flex flex-wrap gap-2">
            <span className="chip bg-gray-900 text-white">All</span>
            {projects.map((p) => (
              <button key={p.id} onClick={() => router.push(`/forms?project_id=${p.id}`)} className="chip bg-white border border-gray-200 text-gray-700 hover:border-brand-400">
                <FolderOpen size={12} /> {p.name}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <div className="text-red-600 text-sm">{error}</div>
        ) : forms.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <FileText size={44} className="mx-auto mb-3 text-gray-300" />
            <p className="text-base font-medium text-gray-600">No forms yet.</p>
            <p className="text-sm mt-1">Start blank, or import one of the ready-made examples in the builder.</p>
            <button onClick={() => setModalOpen(true)} className="btn-primary mt-4"><Plus size={15} /> Create a form</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {forms.map((form, i) => {
              const st = stats[form.id];
              return (
                <div key={form.id} className="card card-hover rise group flex flex-col" style={{ ["--i" as string]: Math.min(i, 8) }}>
                  <button onClick={() => router.push(`/forms/${form.id}/builder`)} className="flex-1 p-5 text-left">
                    <div className="flex items-start gap-3">
                      <span className={`tile h-10 w-10 ${form.is_published ? "tile-moss" : "tile-amber"}`}><FileText size={17} /></span>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-[15px] font-bold leading-snug text-gray-900 line-clamp-2">{form.name}</h2>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className={`chip ${form.is_published ? "bg-moss-50 text-moss-700" : "bg-brand-50 text-brand-800"}`}>
                            {form.is_published ? "Live on phones" : "Draft"}
                          </span>
                          {form.version_num !== null && <span className="font-mono text-[11px] text-gray-400">v{form.version_num}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 flex items-end justify-between">
                      <div>
                        <p className="num text-2xl text-gray-900">{st?.count ?? 0}</p>
                        <p className="text-xs text-gray-500">{st?.count ? <>answers · last {new Date(st.last!).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</> : "no answers yet"}</p>
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 border-t border-gray-100 px-3 py-2">
                    <button onClick={() => router.push(`/forms/${form.id}/builder`)} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100">
                      <PenLine size={13} /> Edit
                    </button>
                    <button onClick={() => router.push(`/submissions?form_id=${form.id}`)} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100">
                      <Inbox size={13} /> Answers
                    </button>
                    {isAdmin && (
                      <button onClick={() => { setDeleteTarget(form); setDeleteConfirm(""); }} className="ml-auto rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600" title="Delete form" aria-label={`Delete ${form.name}`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <Modal open={!!deleteTarget} onClose={() => { setDeleteTarget(null); setDeleteConfirm(""); }} title="Delete form?">
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            This will permanently delete <strong>{deleteTarget?.name}</strong> and all of its data:
          </p>
          <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1">
            <li>All published versions</li>
            <li>All submissions and responses</li>
            <li>All uploaded media files</li>
          </ul>
          <p className="text-sm text-gray-700">This action cannot be undone. Type <strong>delete</strong> to confirm.</p>
          <input
            type="text"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder="delete"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
          />
          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => { setDeleteTarget(null); setDeleteConfirm(""); }}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteConfirm !== "delete" || deleting}
              onClick={handleDeleteForm}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg disabled:opacity-40"
            >
              {deleting ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Form">
        <form onSubmit={handleCreateForm} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Form Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="e.g. Household Survey"
            />
          </div>
          {!projectId && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Project</label>
              {projects.length ? (
                <select value={newProject} onChange={(e) => setNewProject(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm">
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              ) : (
                <p className="text-sm text-gray-500">Create a project on the Dashboard first.</p>
              )}
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg disabled:opacity-50"
            >
              {creating ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function FormsPage() {
  return (
    <Suspense>
      <FormsContent />
    </Suspense>
  );
}
