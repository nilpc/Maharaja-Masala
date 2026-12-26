"use client";

import { useStore } from "@/context/StoreContext";

export function PrivacyClearButton() {
  const { requestConfirm, clearLocalData } = useStore();
  return (
    <button
      type="button"
      className="line"
      onClick={() =>
        requestConfirm({
          title: "Clear local data?",
          message:
            "This clears this browser’s bag, cookbook and saved products. Orders remain in your account.",
          confirmLabel: "Clear local data",
          onConfirm: clearLocalData,
        })
      }
    >
      Clear local data
    </button>
  );
}
