"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, FileText, Inbox, Users, Key, Settings, LogOut, Smartphone, Menu, X, FlaskConical } from "lucide-react";
import { EXTRA_LINKS } from "@/components/Extensions";
import api, { clearAuthCookies } from "@/lib/api";

const NAV_LINKS = [
  { href: "/dashboard",   label: "Dashboard",   icon: LayoutDashboard },
  { href: "/studies",     label: "Studies",     icon: FlaskConical },
  { href: "/forms",       label: "Forms",       icon: FileText },
  { href: "/submissions", label: "Submissions", icon: Inbox },
  { href: "/mobile",      label: "Mobile App",  icon: Smartphone },
  { href: "/users",       label: "Users",       icon: Users },
  { href: "/api-keys",    label: "API Keys",    icon: Key },
  ...EXTRA_LINKS,
  { href: "/settings",    label: "Settings",    icon: Settings },
];

function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/questbee-icon.svg" alt="" width={34} height={34} className="flex-shrink-0 drop-shadow-[0_6px_14px_rgba(245,158,11,.45)]" />
      <span className="font-display text-[19px] font-bold text-white tracking-tight">
        Quest<span className="text-brand-400">bee</span>
      </span>
    </Link>
  );
}

export default function NavSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState<{ email: string; role: string } | null>(null);

  useEffect(() => {
    api.get("/auth/me").then((r) => setMe(r.data)).catch(() => {});
  }, []);
  useEffect(() => setOpen(false), [pathname]);

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
    } catch {
      // ignore errors, still clear cookies and redirect
    }
    clearAuthCookies();
    window.location.href = "/login";
  }

  const nav = (
    <nav className="flex-1 px-3 py-4 space-y-1">
      {NAV_LINKS.map(({ href, label, icon: Icon }) => {
        const isActive = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={`relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors ${
              isActive
                ? "bg-white/10 text-white font-semibold"
                : "font-medium text-moss-100/70 hover:bg-white/5 hover:text-white"
            }`}
          >
            {isActive && <span className="absolute -left-3 top-2 bottom-2 w-1 rounded-r-full bg-brand-400 shadow-[0_0_12px_rgba(251,180,36,.9)]" />}
            <Icon size={17} strokeWidth={2} className={`flex-shrink-0 ${isActive ? "text-brand-400" : ""}`} />
            {label}
          </Link>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="px-3 py-4 border-t border-white/10">
      <div className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
        <span className="tile tile-amber w-8 h-8 text-xs font-bold uppercase">{me?.email?.[0] ?? "·"}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-white">{me?.email ?? "Signed in"}</p>
          <p className="text-[11px] capitalize text-moss-100/60">{me?.role?.replace("_", " ") ?? ""}</p>
        </div>
        <button onClick={handleLogout} title="Log out" aria-label="Log out" className="rounded-lg p-1.5 text-moss-100/70 hover:bg-white/10 hover:text-white transition-colors">
          <LogOut size={16} />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Phones: top bar + slide-down menu */}
      <header className="stage md:hidden sticky top-0 z-40 flex items-center justify-between px-4 py-3 border-b border-white/10">
        <Brand />
        <button onClick={() => setOpen((v) => !v)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} className="rounded-lg p-2 text-white hover:bg-white/10">
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>
      {open && (
        <div className="stage md:hidden fixed inset-x-0 top-[61px] bottom-0 z-40 flex flex-col overflow-y-auto">
          {nav}
          {footer}
        </div>
      )}

      {/* Computers: dark sidebar */}
      <aside className="stage hidden md:flex w-60 flex-shrink-0 flex-col min-h-screen sticky top-0 h-screen">
        <div className="px-5 pt-5 pb-3">
          <Brand />
          <p className="mt-1.5 pl-[44px] text-[11px] font-medium text-moss-100/50">From the field to the paper</p>
        </div>
        {nav}
        {footer}
      </aside>
    </>
  );
}
