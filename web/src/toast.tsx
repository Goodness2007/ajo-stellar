/** Tiny toast system: call `toast(...)` from anywhere, render <Toaster/> once. */
import { useEffect, useState } from "react";
import { EXPLORER } from "./ajo";
import { CheckIcon, AlertIcon, ExternalIcon, InfoIcon } from "./icons";

export interface Toast {
  id: number;
  kind: "ok" | "err" | "info";
  title: string;
  body?: string;
  hash?: string;
}

let nextId = 1;
const listeners = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];
const emit = () => listeners.forEach((l) => l(toasts));

export function toast(kind: Toast["kind"], title: string, body?: string, hash?: string) {
  const t = { id: nextId++, kind, title, body, hash };
  toasts = [...toasts, t].slice(-4);
  emit();
  setTimeout(() => dismiss(t.id), kind === "err" ? 9000 : 6000);
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function Toaster() {
  const [list, setList] = useState<Toast[]>(toasts);
  useEffect(() => {
    listeners.add(setList);
    return () => void listeners.delete(setList);
  }, []);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-icon">
            {t.kind === "ok" ? <CheckIcon /> : t.kind === "err" ? <AlertIcon /> : <InfoIcon />}
          </span>
          <div className="toast-text">
            <strong>{t.title}</strong>
            {t.body && <p>{t.body}</p>}
            {t.hash && (
              <a href={`${EXPLORER}/tx/${t.hash}`} target="_blank" rel="noreferrer">
                View on stellar.expert <ExternalIcon />
              </a>
            )}
          </div>
          <button className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
