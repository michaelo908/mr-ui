"use client";

import { useEffect, useRef } from "react";
import { emitSignal } from "@/lib/signals/client";

export default function ReaderLandingSignal() {
  const emitted = useRef(false);
  useEffect(() => {
    if (emitted.current) return;
    emitted.current = true;
    emitSignal("discovery.landing_viewed", "acquisition", { entry_path: "/reader-side" });
  }, []);
  return null;
}
