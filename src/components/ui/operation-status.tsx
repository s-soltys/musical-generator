"use client";

import * as React from "react";
import { Loader2, Check, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export type OperationState = "idle" | "saving" | "saved" | "error";

export interface OperationStatusProps {
  state: OperationState;
  errorMessage?: string | null;
  onRetry?: () => void;
}

export function OperationStatus({
  state,
  errorMessage,
  onRetry,
}: OperationStatusProps) {
  if (state === "idle") return null;

  if (state === "saving") {
    return (
      <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
        <Loader2 className="h-3 w-3 animate-spin text-[var(--color-accent)]" />
        <span className="text-[var(--color-accent)]">Saving…</span>
      </span>
    );
  }

  if (state === "saved") {
    return (
      <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
        <Check className="h-3 w-3 text-emerald-500" />
        <span className="text-emerald-500">Saved</span>
      </span>
    );
  }

  return (
    <span role="alert" aria-live="polite" className="inline-flex items-center gap-1.5">
      <AlertCircle className="h-3 w-3 text-[var(--color-danger)]" />
      <span className="text-[var(--color-danger)]">{errorMessage ?? "Save failed"}</span>
      {onRetry && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onRetry}
          className="h-6 px-2 text-[10px] text-[var(--color-danger)] hover:bg-[var(--color-surface-2)]"
        >
          Retry
        </Button>
      )}
    </span>
  );
}
