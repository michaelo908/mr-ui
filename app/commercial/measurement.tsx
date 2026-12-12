"use client";

import { useEffect, useRef } from "react";
import { emitSignal } from "@/lib/signals/client";
import styles from "./page.module.css";

export function CommercialVisit() {
  const observed = useRef(false);
  useEffect(() => {
    if (observed.current) return;
    observed.current = true;
    emitSignal("acquisition.commercial_page_viewed", "acquisition");
  }, []);
  return null;
}

export function WhatsAppContact() {
  function recordInterest() {
    emitSignal("acquisition.commercial_whatsapp_clicked", "acquisition");
  }

  return (
    <a className={styles.cta} href="https://wa.me/message/XGLP6A6A3HBAK1" onClick={recordInterest}
      onAuxClick={(event) => { if (event.button === 1) recordInterest(); }}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
        <path d="M20.5 11.7a8.5 8.5 0 0 1-12.6 7.5l-4.5 1.2 1.2-4.4a8.5 8.5 0 1 1 15.9-4.3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M8.8 7.4c-.3-.1-.6 0-.8.2-.7.6-.8 1.3-.6 2.1.6 2.3 2.9 4.6 5.4 5.4 1 .4 2 .3 2.7-.4.4-.4.6-1 .5-1.3-.1-.3-2.2-1.3-2.5-1.2-.2.1-.5.6-.8.9-.2.2-.4.2-.7.1-1.1-.5-2-1.3-2.6-2.4-.1-.3-.1-.4.1-.6.2-.3.6-.6.5-.9-.1-.4-.7-1.8-1.2-1.9Z" fill="currentColor" />
      </svg>
      Message Michael on WhatsApp
    </a>
  );
}
