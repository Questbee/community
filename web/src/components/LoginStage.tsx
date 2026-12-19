"use client";

import { CloudOff, MapPin, RefreshCw, CheckCircle2 } from "lucide-react";

/** The brand stage beside the form: floating sample cards that show what Questbee does. */
export default function LoginStage() {
  return (
    <section className="stage relative hidden lg:flex flex-col justify-center overflow-hidden px-14 xl:px-20">
      <p className="eyebrow !text-brand-400">Self-hosted · offline-first</p>
      <h2 className="mt-4 max-w-md font-display text-[44px] font-extrabold leading-[1.05] text-white">
        Collect in the field. <span className="text-brand-400">Sync when you&rsquo;re back.</span>
      </h2>
      <p className="mt-4 max-w-md text-[15px] leading-relaxed text-moss-100/70">
        Build forms here, fill them on any phone without signal, and every answer lands on your own server.
      </p>

      <div className="relative mt-12 h-[250px] max-w-lg">
        <div className="rise absolute left-0 top-0 w-[290px] rounded-2xl border border-white/10 bg-white/[.07] p-4 backdrop-blur" style={{ ["--i" as string]: 1 }}>
          <div className="flex items-center gap-3">
            <span className="tile tile-amber h-9 w-9"><MapPin size={17} /></span>
            <div>
              <p className="text-sm font-semibold text-white">Household Location</p>
              <p className="font-mono text-[11px] text-moss-100/60">-2.16502, -79.91601 · ±4 m</p>
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-3/4 rounded-full bg-brand-400" /></div>
          <p className="mt-1.5 text-[11px] text-moss-100/60">Community Health Visit · question 6 of 8</p>
        </div>

        <div className="rise absolute right-0 top-14 w-[230px] rounded-2xl border border-white/10 bg-white/[.07] p-4 backdrop-blur" style={{ ["--i" as string]: 3 }}>
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><CloudOff size={15} className="text-brand-400" /> No signal</div>
          <p className="mt-1 text-[12px] text-moss-100/70">12 answers saved on the phone, waiting to sync.</p>
        </div>

        <div className="rise absolute bottom-0 left-16 w-[300px] rounded-2xl border border-moss-400/40 bg-moss-700/60 p-4 backdrop-blur" style={{ ["--i" as string]: 5 }}>
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <RefreshCw size={15} className="text-moss-200" /> Back online
            <CheckCircle2 size={15} className="ml-auto text-moss-200" />
          </div>
          <p className="mt-1 text-[12px] text-moss-100/80">12 answers synced to your server.</p>
        </div>
      </div>
    </section>
  );
}
