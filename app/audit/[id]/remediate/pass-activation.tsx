"use client";
import { useEffect, useState } from "react";

export function PassActivation() {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    let attempts = 0;
    let stopped = false;
    let timer: number;
    async function check() {
      try {
        const response = await fetch("/api/access", { cache: "no-store" });
        const access = response.ok ? await response.json() : null;
        if (stopped) return;
        if (access?.state === "day_pass" || access?.state === "subscriber") { window.location.reload(); return; }
      } catch { /* Retry until the bounded wait has elapsed. */ }
      if (stopped) return;
      attempts += 1;
      if (attempts >= 20) { setTimedOut(true); return; }
      timer = window.setTimeout(check, 3000);
    }
    timer = window.setTimeout(check, 3000);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);
  return <main className="mx-auto max-w-2xl space-y-5 p-10 text-neutral-100"><h1 className="text-3xl font-semibold">Your pass is being activated</h1><p>{timedOut ? "This is taking longer than expected. Your payment was received; please check again shortly or contact support@multirrupt.ai. You don’t need to purchase another pass." : "Your payment was received. We’re preparing your access and will take you back to your audit work shortly."}</p><button type="button" className="text-sky-300 underline" onClick={() => window.location.reload()}>Check access again</button></main>;
}
