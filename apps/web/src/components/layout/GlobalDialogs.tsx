"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { formatDateIN } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import dynamic from "next/dynamic";

const BagDrawer = dynamic(() => import("./BagDrawer").then(m => m.BagDrawer));
const SearchModal = dynamic(() => import("./SearchModal").then(m => m.SearchModal));

const SUMMARY_PATHS = new Set([
  "/",
  "/products",
  "/products/ground-spices",
  "/products/whole-spices",
  "/products/dry-chillies",
  "/products/besan-flours",
]);

export function GlobalDialogs() {
  const pathname = usePathname();
  const {
    bagOpen,
    searchOpen,
    cartCount,
    setBagOpen,
    confirmReq,
    closeConfirm,
    handoverModal,
    closeHandoverModal,
    zoomModal,
    closeZoomModal,
    toast,
    showToast,
  } = useStore();

  // Keep native dialog focus restoration and search state after the first open.
  const [bagReady, setBagReady] = useState(false);
  const [searchReady, setSearchReady] = useState(false);
  if (bagOpen && !bagReady) setBagReady(true);
  if (searchOpen && !searchReady) setSearchReady(true);

  const handoverRef = useRef<HTMLDialogElement>(null);
  const zoomRef = useRef<HTMLDialogElement>(null);
  const [pastHero, setPastHero] = useState(pathname !== "/");

  useEffect(() => {
    if (pathname !== "/") {
      setPastHero(true);
      return;
    }
    const update = () => setPastHero(window.scrollY > 420);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [pathname]);

  useEffect(() => {
    const el = handoverRef.current;
    if (!el) return;
    if (handoverModal && !el.open) el.showModal();
    else if (!handoverModal && el.open) el.close();
  }, [handoverModal]);

  useEffect(() => {
    const el = zoomRef.current;
    if (!el) return;
    if (zoomModal && !el.open) el.showModal();
    else if (!zoomModal && el.open) el.close();
  }, [zoomModal]);

  const copyCode = async () => {
    if (!handoverModal) return;
    try {
      await navigator.clipboard.writeText(handoverModal.code);
      showToast("Delivery code copied.");
    } catch {
      showToast("Select and copy the 6-digit code manually.");
    }
  };

  return (
    <>
      {bagReady && <BagDrawer />}
      {searchReady && <SearchModal />}

      <ConfirmDialog
        open={Boolean(confirmReq)}
        title={confirmReq?.title || ""}
        message={confirmReq?.message || ""}
        confirmLabel={confirmReq?.confirmLabel || "Confirm"}
        onCancel={closeConfirm}
        onConfirm={() => {
          const fn = confirmReq?.onConfirm;
          closeConfirm();
          fn?.();
        }}
      />

      <dialog
        ref={handoverRef}
        aria-labelledby="dt"
        onCancel={(e) => {
          e.preventDefault();
          closeHandoverModal();
        }}
        onClick={(e) => {
          if (e.target === handoverRef.current) closeHandoverModal();
        }}
      >
        <button
          type="button"
          className="x"
          aria-label="Close delivery code"
          onClick={closeHandoverModal}
        >
          ×
        </button>
        <h2 id="dt">{handoverModal?.title || "Delivery code"}</h2>
        {handoverModal && (
          <div>
            <p className="handover-code">{handoverModal.code}</p>
            <button type="button" className="line" onClick={copyCode}>
              Copy code
            </button>
            <p>
              Valid until {formatDateIN(handoverModal.until, true)}. Share this
              code only at handover when paying cash to your delivery partner.
              Never share a login code.
            </p>
          </div>
        )}
      </dialog>

      <dialog
        ref={zoomRef}
        aria-labelledby="dt-zoom"
        onCancel={(e) => {
          e.preventDefault();
          closeZoomModal();
        }}
        onClick={(e) => {
          if (e.target === zoomRef.current) closeZoomModal();
        }}
      >
        <button
          type="button"
          className="x"
          aria-label="Close enlarged photo"
          onClick={closeZoomModal}
        >
          ×
        </button>
        <h2 id="dt-zoom">{zoomModal?.title || ""}</h2>
        {zoomModal && (
          <img
            src={zoomModal.src}
            alt={zoomModal.alt}
            style={{
              maxHeight: "65dvh",
              margin: "auto",
              objectFit: "contain",
              mixBlendMode: "multiply",
            }}
          />
        )}
      </dialog>

      {cartCount > 0 && SUMMARY_PATHS.has(pathname) && pastHero && (
        <button
          id="bagSummary"
          type="button"
          className="cta"
          data-do="bag"
          onClick={() => setBagOpen(true)}
        >
          {cartCount} pack{cartCount === 1 ? "" : "s"} · Review quote →
        </button>
      )}

      <div id="toast" role="status" aria-live="polite" className={toast ? "visible" : undefined}>
        {toast && (
          <>
            <span>{toast.text}</span>
            {toast.actionLabel && toast.onAction && (
              <button type="button" onClick={toast.onAction}>
                {toast.actionLabel}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
