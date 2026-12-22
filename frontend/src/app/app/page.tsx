import React from "react";
import PrivyWrapper from "@/components/PrivyWrapper";
import WorkChainApp from "@/components/WorkChainApp";

export const dynamic = "force-dynamic";

export default function AppPage() {
  const privyAppId =
    process.env.PRIVY_APP_ID || process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";

  return (
    <PrivyWrapper appId={privyAppId}>
      <WorkChainApp />
    </PrivyWrapper>
  );
}
