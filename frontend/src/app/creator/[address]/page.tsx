import React from "react";
import PrivyWrapper from "@/components/PrivyWrapper";
import CreatorPageClient from "@/components/CreatorPageClient";

export const dynamic = "force-dynamic";

export default async function CreatorPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  const appId =
    process.env.PRIVY_APP_ID || process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";

  return (
    <PrivyWrapper appId={appId}>
      <CreatorPageClient creatorAddress={address} />
    </PrivyWrapper>
  );
}
