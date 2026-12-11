"use client";

import type { ReactNode } from "react";

import { Button } from "./Button";
import { Modal } from "./Modal";

/** Asks before an action that changes what learners see or cannot be undone. Says what will happen in plain words. */
export function ConfirmDialog({ open, title, children, confirmLabel, danger, busy, error, disabled, onConfirm, onClose }: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string;
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? "danger" : "primary"} loading={busy} disabled={disabled} onClick={onConfirm}>{confirmLabel}</Button>
    </>}>
      <div className="grid gap-3">
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        {children}
      </div>
    </Modal>
  );
}
