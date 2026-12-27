"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { OtherSignIn } from "@/components/Extensions";
import LoginStage from "@/components/LoginStage";
import api, { setAuthCookies } from "@/lib/api";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.post("/auth/login", { email, password });
      setAuthCookies(res.data.access_token, res.data.refresh_token);
      window.location.href = res.data.force_password_reset ? "/change-password" : "/dashboard";
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401) setError("That email and password don't match. Check them and try again.");
      else if (!status) setError(`Can't reach the Questbee server at ${api.defaults.baseURL}. Is it running?`);
      else if (status === 429) setError("Too many tries. Wait five minutes and try again.");
      else setError("Something went wrong on the server. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <LoginStage />
      <main className="flex items-center justify-center bg-gray-50 px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/questbee-icon.svg" alt="" className="h-12 w-12 drop-shadow-[0_8px_18px_rgba(245,158,11,.45)]" />
            <div>
              <h1 className="font-display text-2xl font-bold text-gray-900">Quest<span className="text-brand-600">bee</span></h1>
              <p className="text-sm text-gray-500">Sign in to your dashboard</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-gray-700">Email</label>
              <input id="email" type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-4 focus:ring-brand-200 focus:border-brand-500" />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-gray-700">Password</label>
              <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-4 focus:ring-brand-200 focus:border-brand-500" />
            </div>

            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}

            <button type="submit" disabled={loading} className="btn-primary w-full !py-2.5">
              {loading ? "Signing in…" : <>Sign in <ArrowRight size={16} /></>}
            </button>
          </form>
          <OtherSignIn />

          <p className="mt-6 text-xs leading-relaxed text-gray-500">
            First time? Use the admin email and password you chose when installing. You&rsquo;ll be asked to set a new password.
          </p>
        </div>
      </main>
    </div>
  );
}
