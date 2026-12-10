"use client";

import { AlertTriangle, RotateCw } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="card mx-auto flex max-w-md flex-col items-center gap-3 p-8 text-center" role="alert">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose/10 text-rose">
        <AlertTriangle size={18} />
      </span>
      <h2 className="font-display text-base font-semibold text-ink">Something went wrong</h2>
      <p className="text-xs leading-relaxed text-muted">
        The page could not load. Your data stays on the server.
      </p>
      {error.digest && <p className="text-[10px] uppercase tracking-wide text-faint">{error.digest}</p>}
      <button type="button" onClick={reset} className="btn-primary mt-1 py-2 text-[11px]">
        <RotateCw size={12} /> Try again
      </button>
    </div>
  );
}
