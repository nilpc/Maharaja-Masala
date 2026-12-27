"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useStore } from "@/context/StoreContext";
import dynamic from "next/dynamic";

const ActionDialogs = dynamic(() => import("./ActionDialogs"));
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
    handoverModal,
    zoomModal,
    toast,
  } = useStore();

  // Keep native dialog focus restoration and search state after the first open.
  const [bagReady, setBagReady] = useState(false);
  const [searchReady, setSearchReady] = useState(false);
  const [actionsReady, setActionsReady] = useState(false);
  if (!actionsReady && (confirmReq || handoverModal || zoomModal)) setActionsReady(true);
  if (bagOpen && !bagReady) setBagReady(true);
  if (searchOpen && !searchReady) setSearchReady(true);

  const [pastHero, setPastHero] = useState(pathname !== "/");

  useEffect(() => {
    if (pathname !== "/") {
      setPastHero(true);
      return;
    }
    if (!cartCount) return;
    const update = () => setPastHero(window.scrollY > 420);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [pathname, cartCount]);

  return (
    <>
      {bagReady && <BagDrawer />}
      {searchReady && <SearchModal />}

      {actionsReady && <ActionDialogs />}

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
