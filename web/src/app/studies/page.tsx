"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, FlaskConical } from "lucide-react";
import NavSidebar from "@/components/NavSidebar";
import Spinner from "@/components/Spinner";
import api, { errorText } from "@/lib/api";

interface Project { id: string; name: string; description: string | null; public_slug: string | null }

export default function StudiesPage() {
  const [list, setList] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.get("/projects/").then((r) => setList(r.data)).catch((e) => setError(errorText(e, "Couldn't load your studies."))); }, []);
  return (
    <div className="qb-shell">
      <NavSidebar />
      <main className="qb-main">
        <h1 className="text-[28px] font-bold text-gray-900">Studies</h1>
        <p className="mb-7 max-w-prose text-gray-600">Each project is a study. Describe it once, and its page, citation and data packages are written for you.</p>
        {error ? <p className="text-red-700">{error}</p> : !list ? <Spinner /> : list.length === 0 ? (
          <div className="card p-10 text-center"><p className="font-semibold">No projects yet</p><p className="mt-1 text-gray-600">Create one on the dashboard, then describe the study here.</p><Link href="/dashboard" className="btn-primary mt-4">Go to the dashboard</Link></div>
        ) : (
          <ul className="card divide-y divide-gray-100">
            {list.map((p) => (
              <li key={p.id}><Link href={`/studies/${p.id}`} className="flex items-center gap-4 p-4 hover:bg-gray-50">
                <span className="tile tile-moss h-10 w-10"><FlaskConical size={18} /></span>
                <span className="min-w-0 flex-1"><span className="block font-semibold text-gray-900">{p.name}</span><span className="block truncate text-sm text-gray-600">{p.description || "No description"}</span></span>
                {p.public_slug && <span className="chip bg-moss-50 text-moss-700">Public page on</span>}
                <ArrowRight size={16} className="text-gray-400" />
              </Link></li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
