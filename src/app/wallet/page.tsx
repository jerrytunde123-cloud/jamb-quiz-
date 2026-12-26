import type { Metadata } from "next";
import { ArenaShell } from "@/components/ArenaShell";
import { WalletPanel } from "@/components/WalletPanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Wallet & Plans · UTME LAB",
  description:
    "Top up your UTME LAB wallet with Paystack, unlock unlimited JAMB practice from ₦100/day, and receive weekly ranking rewards.",
};

export default async function WalletPage({
  searchParams,
}: {
  searchParams: Promise<{
    payment?: string;
    purpose?: string;
    reference?: string;
  }>;
}) {
  const query = await searchParams;
  return (
    <ArenaShell>
      <WalletPanel
        paymentStatus={query.payment ?? null}
        paymentPurpose={query.purpose ?? null}
        paymentReference={query.reference ?? null}
      />
    </ArenaShell>
  );
}
