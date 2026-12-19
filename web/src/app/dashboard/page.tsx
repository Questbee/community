"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FolderOpen, Plus, Trash2, Inbox, FileText, Smartphone, TrendingUp, Check, ArrowRight } from "lucide-react";
import NavSidebar from "@/components/NavSidebar";
import Modal from "@/components/Modal";
import Spinner from "@/components/Spinner";
import { useToast } from "@/components/Toast";
import api from "@/lib/api";

interface FormLite { id: string; name: string; project_id: string; is_published: boolean }
interface Summary {
  total: number;
  last_7_days: number;
  forms: { form_id: string; count: number; last_submitted_at: string | null }[];
  by_day: { date: string; count: number }[];
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function ago(iso: string | null) {
  if (!iso) return "no answers yet";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

interface Project {
  id: string;
  name: string;
  description: string | null;
  tenant_id: string;
  created_at?: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formCounts, setFormCounts] = useState<Record<string, number>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [forms, setForms] = useState<FormLite[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  // Time-of-day greeting is picked in the browser, after load: the page is
  // pre-rendered at build time, when "now" is a different hour.
  const [hello, setHello] = useState("Welcome back");
  useEffect(() => setHello(greeting()), []);

  async function loadProjects() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/projects");
      setProjects(res.data);
    } catch {
      setError("Failed to load projects.");
    } finally {
      setLoading(false);
    }
  }

  async function loadFormCounts() {
    try {
      const res = await api.get("/forms");
      setForms(res.data);
      const counts: Record<string, number> = {};
      for (const form of res.data) {
        counts[form.project_id] = (counts[form.project_id] ?? 0) + 1;
      }
      setFormCounts(counts);
    } catch {
      // non-blocking
    }
  }

  useEffect(() => {
    loadProjects();
    loadFormCounts();
    api.get("/auth/me").then((res) => setIsAdmin(res.data.role === "admin")).catch(() => {});
    api.get("/submissions/summary").then((res) => setSummary(res.data)).catch(() => {});
    api.get("/settings/mobile/devices").then((res) => setDevices(res.data.length)).catch(() => {});
  }, []);

  async function handleDeleteProject() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/projects/${deleteTarget.id}`);
      setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteConfirm("");
      toast("Project deleted.");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setDeleteError(msg ?? "Failed to delete project.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await api.post("/projects", { name: newName, description: newDesc || null });
      setModalOpen(false);
      setNewName("");
      setNewDesc("");
      toast("Project created.");
      await Promise.all([loadProjects(), loadFormCounts()]);
    } catch {
      // keep modal open, user can retry
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="qb-shell">
      <NavSidebar />

      <main className="qb-main">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div className="rise">
            <p className="eyebrow">Dashboard</p>
            <h1 className="mt-1 font-display text-[28px] font-bold text-gray-900">{hello} <span aria-hidden>👋</span></h1>
            <p className="text-sm text-gray-500">
              {summary ? <>{summary.last_7_days} answer{summary.last_7_days === 1 ? "" : "s"} came in this week.</> : "Here's how your field work is going."}
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/submissions" className="btn-ghost"><Inbox size={15} /> Submissions</Link>
            <button onClick={() => setModalOpen(true)} className="btn-primary"><Plus size={15} strokeWidth={2.5} /> New project</button>
          </div>
        </div>

        {/* Headline numbers */}
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "This week", value: summary?.last_7_days, sub: "answers in the last 7 days", tile: "tile-amber", icon: TrendingUp, href: "/submissions" },
            { label: "All answers", value: summary?.total, sub: "since you started", tile: "tile-moss", icon: Inbox, href: "/submissions" },
            { label: "Live forms", value: forms.filter((f) => f.is_published).length, sub: `of ${forms.length} form${forms.length === 1 ? "" : "s"} published`, tile: "tile-sky", icon: FileText, href: "/forms" },
            { label: "Phones", value: devices ?? undefined, sub: "connected to this server", tile: "tile-plum", icon: Smartphone, href: "/mobile" },
          ].map((s, i) => (
            <Link key={s.label} href={s.href} className="card card-hover rise p-4 sm:p-5" style={{ ["--i" as string]: i }}>
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold text-gray-600">{s.label}</p>
                <span className={`tile ${s.tile} h-8 w-8`}><s.icon size={15} /></span>
              </div>
              <p className="num mt-2 text-3xl text-gray-900">{s.value ?? "–"}</p>
              <p className="text-xs text-gray-500">{s.sub}</p>
            </Link>
          ))}
        </div>

        <div className="mb-8 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          {/* Activity chart */}
          <div className="card rise flex flex-col p-5" style={{ ["--i" as string]: 4 }}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-bold text-gray-900">Answers coming in</h2>
              <span className="text-xs text-gray-500">last 14 days</span>
            </div>
            {summary && (() => {
              const max = Math.max(1, ...summary.by_day.map((d) => d.count));
              return (
                <div className="mt-5 flex min-h-[10rem] flex-1 items-end gap-1.5" role="img" aria-label={`Answers per day: ${summary.by_day.map((d) => d.count).join(", ")}`}>
                  {summary.by_day.map((d, i) => {
                    const last = i === summary.by_day.length - 1;
                    return (
                      <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
                        <div
                          className={`w-full rounded-t-md transition-all ${last ? "bg-brand-500" : d.count ? "bg-moss-300 group-hover:bg-moss-400" : "bg-gray-100"}`}
                          style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
                        />
                        <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 px-1.5 py-0.5 text-[11px] font-semibold text-white opacity-0 group-hover:opacity-100">
                          {d.count} · {new Date(d.date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
            {summary && (
              <div className="mt-2 flex justify-between text-[11px] text-gray-400">
                <span>{new Date(summary.by_day[0].date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                <span>today</span>
              </div>
            )}
          </div>

          {/* Setup checklist, or the busiest forms once set up */}
          {(() => {
            const steps = [
              { done: projects.length > 0, label: "Create a project", hint: "A folder for related forms.", action: () => setModalOpen(true) },
              { done: forms.length > 0, label: "Build a form", hint: "Or import one of the examples.", href: projects[0] ? `/forms?project_id=${projects[0].id}` : undefined },
              { done: forms.some((f) => f.is_published), label: "Publish it", hint: "Phones only see published forms.", href: "/forms" },
              { done: (devices ?? 0) > 0, label: "Connect a phone", hint: "Scan a QR code in the app.", href: "/mobile" },
              { done: (summary?.total ?? 0) > 0, label: "Collect your first answer", hint: "Even offline; it syncs later.", href: "/mobile" },
            ];
            const left = steps.filter((x) => !x.done).length;
            if (left > 0 && !loading) {
              return (
                <div className="card rise p-5" style={{ ["--i" as string]: 5 }}>
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-base font-bold text-gray-900">Get set up</h2>
                    <span className="font-mono text-xs text-gray-500">{steps.length - left}/{steps.length}</span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} />
                  </div>
                  <ul className="mt-3 divide-y divide-gray-100">
                    {steps.map((st) => {
                      const body = (
                        <span className="flex items-center gap-3 py-2.5">
                          <span className={`grid h-6 w-6 flex-shrink-0 place-items-center rounded-full ${st.done ? "bg-moss-500 text-white" : "border-2 border-gray-300"}`}>
                            {st.done && <Check size={13} strokeWidth={3} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={`block text-sm font-semibold ${st.done ? "text-gray-400 line-through" : "text-gray-800"}`}>{st.label}</span>
                            {!st.done && <span className="block text-xs text-gray-500">{st.hint}</span>}
                          </span>
                          {!st.done && <ArrowRight size={15} className="text-gray-400" />}
                        </span>
                      );
                      return (
                        <li key={st.label}>
                          {st.done ? body : st.href ? <Link href={st.href} className="block hover:bg-gray-50 rounded-lg">{body}</Link>
                            : <button onClick={st.action} className="block w-full text-left hover:bg-gray-50 rounded-lg">{body}</button>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            }
            const top = [...(summary?.forms ?? [])].sort((x, y) => y.count - x.count).slice(0, 5);
            const nameOf = (id: string) => forms.find((f) => f.id === id)?.name ?? "Form";
            return (
              <div className="card rise p-5" style={{ ["--i" as string]: 5 }}>
                <h2 className="text-base font-bold text-gray-900">Busiest forms</h2>
                {top.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-500">No answers yet. Fill a form on a phone and it shows up here.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-gray-100">
                    {top.map((f) => (
                      <li key={f.form_id}>
                        <Link href={`/submissions?form_id=${f.form_id}`} className="flex items-center gap-3 rounded-lg py-2.5 hover:bg-gray-50">
                          <span className="tile tile-moss h-8 w-8"><FileText size={14} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-gray-800">{nameOf(f.form_id)}</span>
                            <span className="block text-xs text-gray-500">last answer {ago(f.last_submitted_at)}</span>
                          </span>
                          <span className="num text-lg text-gray-900">{f.count}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })()}
        </div>

        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-gray-900">Projects</h2>
          <span className="text-xs text-gray-500">Open one to see its forms</span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-white border border-gray-200 rounded-xl p-6 animate-pulse">
                <div className="h-5 bg-gray-200 rounded w-2/3 mb-3" />
                <div className="h-4 bg-gray-100 rounded w-full mb-2" />
                <div className="h-3 bg-gray-100 rounded w-1/3" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="text-red-600 text-sm">{error}</div>
        ) : projects.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <FolderOpen size={44} className="mx-auto mb-3 text-gray-300" />
            <p className="text-base font-medium text-gray-600">No projects yet.</p>
            <p className="text-sm mt-1">A project holds related forms, like &ldquo;Health visits 2026&rdquo;.</p>
            <button onClick={() => setModalOpen(true)} className="btn-primary mt-4"><Plus size={15} /> Create your first project</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {projects.map((project) => (
              <div key={project.id} className="card card-hover flex items-stretch group">
                <button
                  onClick={() => router.push(`/forms?project_id=${project.id}`)}
                  className="flex-1 text-left p-5 min-w-0"
                >
                  <div className="flex items-start gap-3 mb-2">
                    <span className="tile tile-amber h-9 w-9">
                      <FolderOpen size={16} />
                    </span>
                    <h2 className="pt-1.5 text-base font-bold text-gray-900 leading-snug line-clamp-2">{project.name}</h2>
                  </div>
                  {project.description && (
                    <p className="text-sm text-gray-500 mb-2 line-clamp-2 pl-11">{project.description}</p>
                  )}
                  <div className="flex items-center gap-3 pl-11">
                    {project.created_at && (
                      <p className="text-xs text-gray-400">
                        {new Date(project.created_at).toLocaleDateString()}
                      </p>
                    )}
                    {formCounts[project.id] !== undefined && (
                      <p className="text-xs text-gray-400">
                        {formCounts[project.id]} form{formCounts[project.id] !== 1 ? "s" : ""}
                      </p>
                    )}
                  </div>
                </button>
                {isAdmin && (
                  <button
                    onClick={() => { setDeleteTarget(project); setDeleteConfirm(""); setDeleteError(null); }}
                    className="px-3 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-r-xl border-l border-gray-100 transition-colors opacity-60 sm:opacity-0 sm:group-hover:opacity-100 flex-shrink-0"
                    title="Delete project"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      <Modal open={!!deleteTarget} onClose={() => { setDeleteTarget(null); setDeleteConfirm(""); setDeleteError(null); }} title="Delete project?">
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            You are about to permanently delete <strong>{deleteTarget?.name}</strong>.
          </p>
          <p className="text-sm text-gray-600">
            The project must have no forms. If it still has forms, delete them first.
          </p>
          <p className="text-sm text-gray-700">This action cannot be undone. Type <strong>delete</strong> to confirm.</p>
          <input
            type="text"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder="delete"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
          />
          {deleteError && <p className="text-sm text-red-600">{deleteError}</p>}
          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => { setDeleteTarget(null); setDeleteConfirm(""); setDeleteError(null); }}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteConfirm !== "delete" || deleting}
              onClick={handleDeleteProject}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg disabled:opacity-40"
            >
              {deleting ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Project">
        <form onSubmit={handleCreateProject} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="Project name"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Description <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="What is this project for?"
            />
          </div>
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
