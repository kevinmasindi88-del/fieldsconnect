// Only standard Paystack secret keys are supported by this integration.
// Explicit mode is mandatory; never infer a deployment's intended mode from its key.
export type PaystackMode = "test" | "live";

export function resolvePaystackMode(expectedMode: unknown, secretKey: unknown): PaystackMode | null {
  if (expectedMode !== "test" && expectedMode !== "live") return null;
  if (typeof secretKey !== "string" || !/^sk_(test|live)_[A-Za-z0-9]+$/.test(secretKey)) return null;
  return secretKey.startsWith("sk_" + expectedMode + "_") ? expectedMode : null;
}

export function matchesVerifiedPaystackMode(expectedMode: PaystackMode, verifiedDomain: unknown): boolean {
  return (expectedMode === "test" || expectedMode === "live") && verifiedDomain === expectedMode;
}
