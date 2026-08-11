import { PaymentStatus } from "../types";

/**
 * Mock payment processor.
 * Simulates an external payment gateway call.
 *
 * Deterministic override: pass `forceFail: true` (e.g. from a test or a
 * special card token) to simulate a failed payment on demand.
 * Otherwise, succeeds by default so the happy path is easy to demo.
 */
export async function processMockPayment(options?: {
  forceFail?: boolean;
}): Promise<PaymentStatus> {
  // simulate network latency
  await new Promise((resolve) => setTimeout(resolve, 50));

  if (options?.forceFail) {
    return "failed";
  }

  return "success";
}
