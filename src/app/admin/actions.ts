"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isValidAdminKey } from "@/lib/auth";
import { verifyAndSettlePayment } from "@/lib/monetization";

async function requireAdmin(): Promise<void> {
  const cookieStore = await cookies();
  const sessionKey = cookieStore.get("admin_session")?.value;
  if (!isValidAdminKey(sessionKey)) redirect("/admin?error=invalid");
}

/**
 * Manually re-verify a pending Paystack payment from the admin dashboard.
 * Uses the same idempotent server-side verification and settlement path as the
 * callback and webhook, so clicking it can never double-credit a wallet/pass.
 */
export async function reconcilePayment(formData: FormData): Promise<void> {
  await requireAdmin();

  const reference = String(formData.get("reference") || "").trim();
  if (!reference) redirect("/admin?reconciled=error");

  let outcome: "settled" | "already" | "failed" | "error" = "error";
  let reason = "";
  try {
    const result = await verifyAndSettlePayment(reference);
    if (result.ok) {
      outcome = result.alreadySettled ? "already" : "settled";
    } else {
      outcome = "failed";
      reason = result.reason || "not_confirmed";
    }
  } catch (err) {
    console.error(
      "[admin] payment reconciliation failed:",
      err instanceof Error ? err.message : err
    );
  }

  redirect(
    `/admin?reconciled=${outcome}${
      reason ? `&reason=${encodeURIComponent(reason)}` : ""
    }`
  );
}
