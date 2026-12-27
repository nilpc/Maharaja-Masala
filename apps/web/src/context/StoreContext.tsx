"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CatalogProduct, SessionResponse } from "@maharaja/shared";
import { apiFetch } from "@/lib/api";

interface LocalState {
  cart: Record<string, number>;
  saved: string[];
  cookbook: number[];
  recent: string[];
  searches: string[];
}

const DEFAULT_LOCAL: LocalState = {
  cart: {},
  saved: [],
  cookbook: [],
  recent: [],
  searches: [],
};

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
}

export interface HandoverModalState {
  title: string;
  code: string;
  until: string;
}

export interface ZoomModalState {
  title: string;
  src: string;
  alt: string;
}

interface ToastState {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface StoreContextValue {
  products: CatalogProduct[];
  productById: (id: string) => CatalogProduct | undefined;
  cart: Record<string, number>;
  cartCount: number;
  saved: string[];
  cookbook: number[];
  recent: string[];
  searches: string[];
  session: SessionResponse | null;
  refreshSession: () => Promise<SessionResponse | null>;
  addToCart: (id: string, qty?: number) => void;
  addManyToCart: (entries: Array<[string, number]>) => void;
  setCartQty: (id: string, qty: number) => void;
  clearCart: () => void;
  toggleSaved: (id: string) => void;
  toggleCookbook: (recipeId: number) => void;
  markRecent: (id: string) => void;
  addSearch: (term: string) => void;
  clearLocalData: () => void;
  bagOpen: boolean;
  setBagOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  confirmReq: ConfirmRequest | null;
  requestConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;
  handoverModal: HandoverModalState | null;
  openHandoverModal: (data: HandoverModalState) => void;
  closeHandoverModal: () => void;
  zoomModal: ZoomModalState | null;
  openZoomModal: (data: ZoomModalState) => void;
  closeZoomModal: () => void;
  toast: ToastState | null;
  showToast: (text: string, actionLabel?: string, onAction?: () => void) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function readStorage(): LocalState {
  if (typeof window === "undefined") return DEFAULT_LOCAL;
  try {
    const stored = window.localStorage.getItem("mmStore2");
    if (!stored) return DEFAULT_LOCAL;
    const raw = JSON.parse(stored);
    return {
      cart: raw.cart && typeof raw.cart === "object" ? raw.cart : {},
      saved: Array.isArray(raw.saved) ? raw.saved : [],
      cookbook: Array.isArray(raw.cookbook) ? raw.cookbook : [],
      recent: Array.isArray(raw.recent) ? raw.recent : [],
      searches: Array.isArray(raw.searches) ? raw.searches : [],
    };
  } catch {
    return DEFAULT_LOCAL;
  }
}

export function StoreProvider({
  initialProducts,
  children,
}: {
  initialProducts: CatalogProduct[];
  children: React.ReactNode;
}) {
  const [products, setProducts] = useState<CatalogProduct[]>(initialProducts);
  const [local, setLocal] = useState<LocalState>(DEFAULT_LOCAL);
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<SessionResponse | null>(null);

  const [bagOpen, setBagOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [handoverModal, setHandoverModal] = useState<HandoverModalState | null>(null);
  const [zoomModal, setZoomModal] = useState<ZoomModalState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const writeLocal = useCallback((updater: (prev: LocalState) => LocalState) => {
    setLocal((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      try {
        window.localStorage.setItem("mmStore2", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const showToast = useCallback(
    (text: string, actionLabel?: string, onAction?: () => void) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ text, actionLabel, onAction });
      toastTimer.current = setTimeout(
        () => setToast(null),
        actionLabel ? 5000 : 3200,
      );
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiFetch<SessionResponse>("session");
      setSession(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    setLocal(readStorage());
    setHydrated(true);

    // Refresh catalog and session without blocking first paint
    apiFetch<CatalogProduct[]>("catalog")
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setProducts(list);
          writeLocal((prev) => {
            const entries = Object.entries(prev.cart);
            if (!entries.length) return prev;
            const validIds = new Set(list.map((p) => p.id));
            const nextCart: Record<string, number> = {};
            for (const [k, v] of entries) {
              if (validIds.has(k) && v > 0) nextCart[k] = v;
            }
            if (Object.keys(nextCart).length === entries.length) return prev;
            return { ...prev, cart: nextCart };
          });
        }
      })
      .catch(() => {});

    void refreshSession();

    const onStorage = (e: StorageEvent) => {
      if (e.key === "mmStore2") setLocal(readStorage());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refreshSession, writeLocal]);

  const productById = useCallback(
    (id: string) => products.find((p) => p.id === id),
    [products],
  );

  const addToCart = useCallback(
    (id: string, qty = 1) => {
      const p = products.find((x) => x.id === id);
      if (!p) return;
      writeLocal((prev) => ({
        ...prev,
        cart: {
          ...prev.cart,
          [id]: Math.min(999, (prev.cart[id] || 0) + qty),
        },
      }));
      showToast(`${p.name} added`, "View bag →", () => setBagOpen(true));
    },
    [products, showToast, writeLocal],
  );

  const addManyToCart = useCallback(
    (entries: Array<[string, number]>) => {
      const valid = entries.filter(
        ([id, qty]) => qty > 0 && products.some((p) => p.id === id),
      );
      if (!valid.length) return;
      const totalPacks = valid.reduce((sum, [, qty]) => sum + qty, 0);
      writeLocal((prev) => {
        const nextCart = { ...prev.cart };
        for (const [id, qty] of valid) {
          nextCart[id] = Math.min(999, (nextCart[id] || 0) + qty);
        }
        return { ...prev, cart: nextCart };
      });
      showToast(
        `${totalPacks} pack${totalPacks === 1 ? "" : "s"} added`,
        "View bag →",
        () => setBagOpen(true),
      );
    },
    [products, showToast, writeLocal],
  );

  const setCartQty = useCallback(
    (id: string, qty: number) => {
      writeLocal((prev) => {
        const nextCart = { ...prev.cart };
        if (qty > 0) nextCart[id] = Math.min(999, qty);
        else delete nextCart[id];
        return { ...prev, cart: nextCart };
      });
    },
    [writeLocal],
  );

  const clearCart = useCallback(() => {
    writeLocal((prev) => ({ ...prev, cart: {} }));
  }, [writeLocal]);

  const toggleSaved = useCallback(
    (id: string) => {
      let nextSaved: string[] = [];
      writeLocal((prev) => {
        nextSaved = prev.saved.includes(id)
          ? prev.saved.filter((x) => x !== id)
          : [...prev.saved, id];
        return { ...prev, saved: nextSaved };
      });
      if (session?.user) {
        void apiFetch("preferences", { saved: nextSaved }).catch(() => {});
      }
    },
    [session?.user, writeLocal],
  );

  const toggleCookbook = useCallback(
    (recipeId: number) => {
      writeLocal((prev) => ({
        ...prev,
        cookbook: prev.cookbook.includes(recipeId)
          ? prev.cookbook.filter((x) => x !== recipeId)
          : [...prev.cookbook, recipeId],
      }));
    },
    [writeLocal],
  );

  const markRecent = useCallback(
    (id: string) => {
      if (!hydrated) return;
      writeLocal((prev) => ({
        ...prev,
        recent: [id, ...prev.recent.filter((x) => x !== id)].slice(0, 6),
      }));
    },
    [hydrated, writeLocal],
  );

  const addSearch = useCallback(
    (term: string) => {
      const cleaned = term.trim().slice(0, 60);
      if (!cleaned) return;
      writeLocal((prev) => ({
        ...prev,
        searches: [cleaned, ...prev.searches.filter((x) => x !== cleaned)].slice(0, 5),
      }));
    },
    [writeLocal],
  );

  const clearLocalData = useCallback(() => {
    try {
      window.localStorage.removeItem("mmStore2");
    } catch {}
    setLocal(DEFAULT_LOCAL);
    showToast("Local browser data cleared.");
  }, [showToast]);

  const cartCount = Object.values(local.cart).reduce((a, b) => a + b, 0);

  return (
    <StoreContext.Provider
      value={{
        products,
        productById,
        cart: local.cart,
        cartCount,
        saved: local.saved,
        cookbook: local.cookbook,
        recent: local.recent,
        searches: local.searches,
        session,
        refreshSession,
        addToCart,
        addManyToCart,
        setCartQty,
        clearCart,
        toggleSaved,
        toggleCookbook,
        markRecent,
        addSearch,
        clearLocalData,
        bagOpen,
        setBagOpen,
        searchOpen,
        setSearchOpen,
        confirmReq,
        requestConfirm: (req) => setConfirmReq(req),
        closeConfirm: () => setConfirmReq(null),
        handoverModal,
        openHandoverModal: (data) => setHandoverModal(data),
        closeHandoverModal: () => setHandoverModal(null),
        zoomModal,
        openZoomModal: (data) => setZoomModal(data),
        closeZoomModal: () => setZoomModal(null),
        toast,
        showToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}
