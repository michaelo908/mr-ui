"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  GRAVITAS_RESUME_MARKER_KEY,
  GRAVITAS_RESUME_TARGET,
  isValidResumeTarget,
} from "@/lib/gravitas-workspace";
import { JUMP_IN_CONSENT_DISCLOSURE } from "@/lib/acquisition-funnels";

function getValidatedNextTarget() {
  const queryTarget = new URLSearchParams(window.location.search).get("next");
  if (isValidResumeTarget(queryTarget)) return queryTarget;
  const storedTarget = window.localStorage.getItem(GRAVITAS_RESUME_MARKER_KEY);
  return isValidResumeTarget(storedTarget) ? storedTarget : "/workbench";
}

export default function LoginPage() {
  const supabase = useMemo(() => createClient(), []);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [token, setToken] = useState("");
  const [isJumpInSignIn, setIsJumpInSignIn] = useState(false);
  const [isAuditSignIn, setIsAuditSignIn] = useState(false);
  // Enable only for the verified staging and production Auth projects.
  const otpEnabled = [
    "https://gglalhqmdnbdygcxasyd.supabase.co",
    "https://ixhbcjippdxzdhlerndj.supabase.co",
  ].includes(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (sending || !otpEnabled) return;
    if (!/^\d{6}$/.test(token)) {
      setMessage("Enter the six-digit code from your email.");
      return;
    }
    setSending(true);
    setMessage("");
    try {
      const verifyResponse = await fetch("/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), token }),
      });
      if (!verifyResponse.ok) {
        setMessage("That code could not be verified. Check the code or request a new one.");
      } else {
        window.location.href = getValidatedNextTarget();
      }
    } catch {
      setMessage("We could not verify the code. Please try again.");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    const target = getValidatedNextTarget();
    setIsJumpInSignIn(target === GRAVITAS_RESUME_TARGET);
    setIsAuditSignIn(/^\/audit(?:[/?#]|$)/.test(target));

    async function hydrateFromHash() {
      const hash = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : "";

      if (!hash) return false;

      const params = new URLSearchParams(hash);
      const access_token = params.get("access_token");
      const refresh_token = params.get("refresh_token");

      if (access_token && refresh_token) {
        const { error } = await supabase.auth.setSession({
          access_token,
          refresh_token,
        });

        if (!error) {
          window.history.replaceState({}, "", "/login");
          window.location.href = getValidatedNextTarget();
          return true;
        }
      }

      return false;
    }

    async function checkSession() {
      if (new URLSearchParams(window.location.search).get("error") === "auth_callback") {
        setMessage("This login link could not be completed. Request a new link and open it in the same browser.");
      }

      const handledHash = await hydrateFromHash();
      if (handledHash) return;

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (mounted && user) {
        window.location.href = getValidatedNextTarget();
      }
    }

    checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted || !session || (event !== "SIGNED_IN" && event !== "INITIAL_SESSION")) return;

      // Supabase holds its auth lock while notifying listeners. Defer the
      // network call until the callback has returned to avoid a session deadlock.
      window.setTimeout(() => {
        if (!mounted) return;
        void supabase.auth.getUser().then(({ data: { user } }) => {
          if (mounted && user) window.location.href = getValidatedNextTarget();
        }).catch(() => {
          // Keep the sign-in screen available if session verification fails.
        });
      }, 0);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;

    setSending(true);
    setMessage("");
    const nextTarget = getValidatedNextTarget();

    try {
      const loginResponse = await fetch("/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          next: nextTarget,
          marketingConsent: nextTarget === GRAVITAS_RESUME_TARGET,
        }),
      });
      const result = await loginResponse.json().catch(() => null);

      if (!loginResponse.ok) {
        setMessage(
          typeof result?.error === "string"
            ? result.error
            : "We could not send a login link. Please try again."
        );
      } else {
        setCodeSent(otpEnabled);
        setMessage(otpEnabled ? "Check your email for the six-digit sign-in code." : "Check your email for the login link.");
      }

    } catch {
      setMessage("We could not send your sign-in email. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="gravitas-shell flex min-h-screen items-center justify-center px-4 py-10 text-neutral-100">
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-9 flex justify-center">
          {isAuditSignIn ? <div className="text-center"><div className="font-serif text-5xl font-bold tracking-tight text-[#dbfb71] sm:text-6xl">Reader Side</div><p className="mt-2 text-xs uppercase tracking-[.25em] text-neutral-400">Powered by Multirrupt</p></div> : <div
            role="img"
            aria-label="Multirrupt Narrative Intelligence"
            className="gravitas-blue-logo gravitas-login-logo"
          />}
        </div>

        <form
          onSubmit={codeSent ? handleVerify : handleLogin}
          className="gravitas-header flex w-full flex-col gap-4 rounded-2xl p-6 sm:p-7"
        >
          <div className="text-center">
            <h1 className="text-xl font-semibold">{isAuditSignIn ? "Sign in to Reader Side" : "Sign in to Multirrupt"}</h1>

            {isAuditSignIn ? <p className="mt-2 text-sm text-neutral-400">Sign in or create your free account to save your reports. You’ll return to Reader Side to continue.</p> : <>
              <p className="mt-2 text-sm text-neutral-400">Narrative analysis and rewrite engine</p>
              <p className="mt-2 text-sm text-neutral-400">See how your message will land before you send it.</p>
            </>}

            <p className="mt-2 text-sm text-neutral-400">
              {isAuditSignIn ? "Enter your email address." : "Enter the email address you use for Multirrupt."}
            </p>

            <p className="mt-2 text-sm text-neutral-500">
              {otpEnabled ? "We’ll email you a six-digit sign-in code. No password needed." : "We’ll email you a sign-in link. No password needed."}
            </p>
          </div>

          <input
            type="email"
            aria-label="Email address"
            autoComplete="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={sending || codeSent}
            className="rounded-xl border border-neutral-700 bg-black/30 p-3 text-neutral-100 shadow-inner outline-none transition focus:border-sky-500/70 disabled:cursor-not-allowed disabled:opacity-60"
            required
          />

          {codeSent && (
            <input
              type="text"
              aria-label="Six-digit sign-in code"
              placeholder="Six-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={token}
              onChange={(e) => setToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
              disabled={sending}
              className="rounded-xl border border-neutral-700 bg-black/30 p-3 text-neutral-100"
              required
            />
          )}

          <button
            type="submit"
            disabled={sending}
            className={`rounded-xl border border-sky-300/30 p-3 font-semibold text-[#07111d] shadow-[0_10px_30px_rgba(46,139,236,0.18)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70 ${
              isAuditSignIn ? "bg-[#dbfb71]" : sending ? "animate-pulse bg-sky-200" : "bg-[#58a6ff]"
            }`}
          >
            {sending ? (codeSent ? "Verifying..." : "Sending...") : (codeSent ? "Verify code" : otpEnabled ? "Send sign-in code" : "Send login link")}
          </button>

          {!codeSent && isJumpInSignIn ? (
            <p className="text-center text-xs leading-5 text-neutral-500">{JUMP_IN_CONSENT_DISCLOSURE}</p>
          ) : null}

          {codeSent && (
            <button type="button" disabled={sending} onClick={() => {
              setCodeSent(false);
              setToken("");
              setMessage("");
            }}>Request another code or use a different email</button>
          )}

          {message && <p className="text-sm text-neutral-400">{message}</p>}
        </form>
        {!isAuditSignIn && <p className="mt-6 text-center text-sm text-neutral-400">
          New to Multirrupt? — just{" "}
          <Link href="/jump-in" className="text-sky-300 underline underline-offset-4 hover:text-sky-200">
            Jump In here
          </Link>
        </p>}
      </div>
    </main>
  );
}
