import { Component, useEffect, useRef, useState, type ReactNode } from "react";

import type { Copy, Lang } from "../lib/i18n";
import { formatCountdown, formatDateTime } from "../provider";

/** Self-contained 1-second timer so parent views do not re-render every tick. */
export function Countdown({
  targetMs,
  expiredLabel,
  lang,
  onExpire,
}: {
  targetMs: number;
  expiredLabel: string;
  lang: Lang;
  onExpire?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const firedRef = useRef(Date.now() >= targetMs);

  useEffect(() => {
    firedRef.current = Date.now() >= targetMs;
    setNow(Date.now());
    if (firedRef.current) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= targetMs && !firedRef.current) {
        firedRef.current = true;
        onExpire?.();
        window.clearInterval(id);
      }
    }, 1_000);
    return () => window.clearInterval(id);
  }, [targetMs, onExpire]);

  return (
    <time
      dateTime={new Date(targetMs).toISOString()}
      title={formatDateTime(targetMs, lang)}
      className="tabular"
    >
      {formatCountdown(targetMs, now, expiredLabel)}
    </time>
  );
}

export function RelativeSyncTime({
  syncedAt,
  loading,
  copy,
}: {
  syncedAt: number | null;
  loading: boolean;
  copy: Copy["header"];
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!syncedAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, [syncedAt]);

  if (loading) return <span className="sync-meta">{copy.syncing}</span>;
  if (!syncedAt) return null;
  const sec = Math.max(0, Math.floor((now - syncedAt) / 1000));
  return (
    <span className="sync-meta tabular">
      {sec < 8 ? copy.syncedJustNow : copy.syncedAgo(sec)}
    </span>
  );
}

export function CopyButton({
  value,
  label,
  copiedLabel,
  ariaLabel,
  className = "btn btn-ghost btn-xs",
}: {
  value: string;
  label: string;
  copiedLabel: string;
  ariaLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_800);
    } catch {
      // Clipboard API unavailable in non-secure context.
    }
  };

  return (
    <button
      type="button"
      className={className}
      aria-label={ariaLabel}
      onClick={(e) => void handleCopy(e)}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  titleId,
  title,
  closeLabel,
  size = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  titleId: string;
  title: string;
  closeLabel: string;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;

    // Move keyboard focus into the dialog on open.
    if (dialog) {
      const focusables = dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      (focusables[0] ?? dialog).focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialog) {
        const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (focusables.length === 0) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prevFocus?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`modal ${size === "lg" ? "modal-lg" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={closeLabel}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type EBState = { hasError: boolean; message: string };

export class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): EBState {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      const isEs = (() => {
        try {
          return localStorage.getItem("rotavault_lang_v1") === "es";
        } catch {
          return false;
        }
      })();
      return (
        <div className="shell" style={{ paddingTop: 72 }}>
          <div className="card" style={{ maxWidth: 520, margin: "0 auto", textAlign: "center" }}>
            <h2 style={{ margin: 0 }}>
              {isEs
                ? "Ocurrió un error inesperado al mostrar RotaVault."
                : "Something went wrong rendering RotaVault."}
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              {this.state.message}
            </p>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.location.reload()}
              >
                {isEs ? "Recargar página" : "Reload page"}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
