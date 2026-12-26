"use client";

import { useEffect, useRef } from "react";

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="review-action"
      aria-labelledby="confirm-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
    >
      <button
        type="button"
        className="x"
        aria-label="Close confirmation"
        onClick={onCancel}
      >
        ×
      </button>
      <h2 id="confirm-dialog-title">{title}</h2>
      <p>{message}</p>
      <div className="pair" style={{ marginTop: 24 }}>
        <button type="button" className="cta" onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="line" onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
    </dialog>
  );
}
