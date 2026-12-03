import type { ReactNode } from "react";

export function OperationsCount({ value }: { value: number }) {
  return <span className="ml-2 inline-flex shrink-0 items-center rounded-full bg-blue-100 px-2.5 py-0.5 align-middle text-xs font-semibold tabular-nums text-blue-700">{value}</span>;
}

export function OperationsStatus({ status, children }: { status: string; children?: ReactNode }) {
  const tone = ["active", "approved", "published", "resolved", "completed", "activated", "accepted", "actioned"].includes(status)
    ? "bg-emerald-50 text-emerald-700"
    : ["pending", "submitted_for_review", "open", "reviewing", "pending_approval", "invited", "pending_acceptance", "accepted_pending_approval", "pending_review", "submitted", "awaiting_approval"].includes(status)
      ? "bg-blue-100 text-blue-700"
      : ["changes_requested", "escalated", "expired", "warning", "warned"].includes(status)
        ? "bg-amber-50 text-amber-800"
        : ["rejected", "declined", "revoked", "suspended", "removed"].includes(status)
          ? "bg-red-50 text-red-700"
          : "bg-slate-100 text-slate-600";
  return <span className={`inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${tone}`}>{children ?? status.replaceAll("_", " ")}</span>;
}
