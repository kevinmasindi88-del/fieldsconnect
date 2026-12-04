function rawErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === "object" && error !== null && "message" in error &&
      typeof error.message === "string" && error.message.trim()) return error.message.trim();
  return fallback;
}

// Avoid surfacing backend identifiers, credentials, storage paths, database diagnostics or URLs.
// Ordinary domain validation messages remain useful; sensitive diagnostics stay internal.
export function getErrorMessage(error: unknown, fallback: string): string {
  const raw = rawErrorMessage(error, fallback);
  if (isSuspensionMessage(raw)) return "Account suspended. Platform activity is unavailable until the suspension ends.";
  if (/mentorship_requests_one_open_pair_idx|duplicate key value.*mentorship_requests/i.test(raw)) return "Request already sent and is pending approval.";
  if (/(?:https?:\/\/|supabase|postgrest|postgres|sqlstate|row.level security|permission denied for|violates|duplicate key|foreign key|constraint|\brelation\b|\bschema\b|\bcolumn\b|\bfunction\b.*does not exist|\b(?:jwt|bearer|access.token|refresh.token|service.role|api.key)\b|\bPGRST\d+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|(?:storage|object|bucket)\s*(?:path|not found|error)|[\r\n])/i.test(raw)) return fallback;
  if (typeof error === "object" && error !== null && !(error instanceof Error)) return fallback;
  if (raw.length > 240) return fallback;
  return raw;
}

export function isSuspensionMessage(message: string | null): boolean {
  if (!message) return false;

  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("account suspended") ||
    normalizedMessage.includes("account is currently suspended") ||
    normalizedMessage.includes("platform activity is unavailable")
  );
}

export function getActionErrorMessage(
  error: unknown,
  actionDescription: string
): string {
  const rawMessage = rawErrorMessage(
    error,
    `Unable to ${actionDescription}.`
  );

  const normalizedMessage = rawMessage.toLowerCase();

  if (
    normalizedMessage.includes(
      "mentorship_requests_one_open_pair_idx"
    ) ||
    (
      normalizedMessage.includes("duplicate key value") &&
      normalizedMessage.includes("mentorship_requests")
    )
  ) {
    return "Request already sent and is pending approval.";
  }

  if (isSuspensionMessage(rawMessage)) {
    return `Unable to ${actionDescription} — account suspended. Platform activity is unavailable until the suspension ends.`;
  }

  return getErrorMessage(error, `Unable to ${actionDescription}.`);
}

export function getMessageAlertClass(message: string | null): string {
  return isSuspensionMessage(message)
    ? "rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-700"
    : "rounded-lg border p-3 text-sm text-gray-700";
}