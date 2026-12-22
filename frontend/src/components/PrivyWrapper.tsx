"use client";

import React from "react";
import { PrivyProvider } from "@privy-io/react-auth";
import { baseSepolia } from "viem/chains";

export default function PrivyWrapper({
  appId,
  children,
}: {
  appId: string;
  children: React.ReactNode;
}) {
  if (!appId) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#eef2f7]">
        <div className="bg-white border border-rose-200 rounded-xl p-6 max-w-md text-sm text-rose-900 space-y-2">
          <div className="font-bold text-base">Missing PRIVY_APP_ID</div>
          <p>Add PRIVY_APP_ID to frontend/.env and restart the server.</p>
        </div>
      </div>
    );
  }

  return (
    <PrivyProvider
      appId={appId}
      config={{
        defaultChain: baseSepolia,
        supportedChains: [baseSepolia],
        loginMethods: ["email", "google", "wallet"],
        appearance: {
          theme: "light",
          accentColor: "#1d4ed8",
        },
        embeddedWallets: {
          ethereum: {
            createOnLogin: "users-without-wallets",
          },
          showWalletUIs: false,
        },
      }}
    >
      {children}
    </PrivyProvider>
  );
}
