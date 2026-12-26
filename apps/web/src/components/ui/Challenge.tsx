"use client";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

export function Challenge({ siteKey, action }: {siteKey: string; action: string}) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const api = (window as Window & { turnstile?: Widget }).turnstile;
    if (!ready || !api || !box.current) return;
    const id = api.render(box.current, {
      sitekey: siteKey, action, size: "flexible",
      "error-callback": () => setFailed(true),
      callback: () => setFailed(false),
    });
    return () => api.remove(id);
  }, [ready, siteKey, action]);
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      onReady={() => setReady(true)} onError={() => setFailed(true)} />
    <div ref={box} />
    {failed && <p role="alert">Verification could not load. Refresh the page to retry.</p>}
  </>;
}
