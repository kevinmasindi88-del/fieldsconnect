export const sessionCents = 1000;

export function verifiedVideoPayment(
  result: { status?: unknown; data?: Record<string, unknown> } | null,
  reference: string,
  mode: "test" | "live",
) {
  const tx = result?.data;
  return (
    result?.status === true &&
    tx?.status === "success" &&
    tx.reference === reference &&
    tx.domain === mode &&
    tx.amount === sessionCents &&
    tx.currency === "ZAR"
  );
}
