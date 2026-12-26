"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/context/StoreContext";
import { apiFetch } from "@/lib/api";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            nonce?: string;
            callback: (res: { credential: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function AuthBox({ onSuccess }: { onSuccess?: () => void }) {
  const { session, refreshSession, showToast } = useStore();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"start" | "verify">("start");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!session?.clientId || !session?.nonce || !googleBtnRef.current) return;
    const renderBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: session.clientId,
        nonce: session.nonce,
        callback: async (res) => {
          setError("");
          try {
            await apiFetch("google", { credential: res.credential });
            await refreshSession();
            showToast("Signed in with Google.");
            onSuccess?.();
          } catch (err: any) {
            setError(err.message || "Google sign-in failed.");
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "outline",
        size: "large",
        shape: "pill",
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return;
    }
    const existing = document.querySelector(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      existing.addEventListener("load", renderBtn, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
  }, [onSuccess, refreshSession, session?.clientId, session?.nonce, showToast]);

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await apiFetch("email/start", { email: email.trim() });
      setStep("verify");
      setInfo("We sent a 6-digit verification code to your email.");
    } catch (err: any) {
      setError(err.message || "Could not send code.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiFetch("email/verify", { email: email.trim(), code: code.trim() });
      await refreshSession();
      showToast("Email verified.");
      onSuccess?.();
    } catch (err: any) {
      setError(err.message || "Invalid or expired code.");
    } finally {
      setBusy(false);
    }
  };

  const [showTestLogin, setShowTestLogin] = useState(false);
  const testing = !!session?.emailTestMode;
  const googleOnly = session?.emailLogin === false && Boolean(session?.clientId);

  return (
    <div className="ops-box" style={{ maxWidth: 480 }}>
      <h2>Sign in</h2>
      {googleOnly || testing ? (
        <>
          <p>
            Continue with Google to track quotes, manage wholesale requests, or
            open seller &amp; delivery partner consoles.
          </p>
          <div ref={googleBtnRef} style={{ marginTop: 14 }} />
          {testing && !googleOnly && (
            <button type="button" className="ghost" style={{ marginTop: 16 }}
              aria-expanded={showTestLogin} onClick={() => setShowTestLogin(!showTestLogin)}>
              {showTestLogin ? "Hide test sign-in" : "Test account sign-in"}
            </button>
          )}
        </>
      ) : null}
      {!googleOnly && (!testing || showTestLogin) && (
        <>
          {testing ? <p>Email codes are available only to the designated test account.</p> : <p>
            Verify your email with a one-time code or continue with Google to
            track quotes and place requests.
          </p>}

          {step === "start" ? (
            <form id="start" onSubmit={sendCode}>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="cta"
                disabled={busy || session?.emailLogin === false}
                style={{ marginTop: 12 }}
              >
                {busy ? "Sending…" : "Send sign-in code"}
              </button>
            </form>
          ) : (
            <form id="verify" onSubmit={verifyCode}>
              <label>
                6-digit code sent to {email}
                <input
                  name="code"
                  type="text"
                  inputMode="numeric"
                  required
                  pattern="\d{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <div className="pair" style={{ marginTop: 12 }}>
                <button type="submit" className="cta" disabled={busy}>
                  {busy ? "Verifying…" : "Verify & continue"}
                </button>
                <button
                  type="button"
                  className="line"
                  onClick={() => {
                    setStep("start");
                    setCode("");
                  }}
                >
                  Change email
                </button>
              </div>
            </form>
          )}

          {!testing && session?.clientId && (
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--edge)" }}>
              <p style={{ marginTop: 0, fontSize: 14, color: "var(--muted)" }}>
                Or continue with Google (required for seller &amp; delivery partner consoles):
              </p>
              <div ref={googleBtnRef} />
            </div>
          )}
        </>
      )}

      {info && (
        <p role="status" className="pin-ok" style={{ marginBottom: 0 }}>
          {info}
        </p>
      )}
      {error && (
        <p role="alert" className="pin-no" style={{ marginBottom: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
