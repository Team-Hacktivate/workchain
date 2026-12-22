import { NextRequest, NextResponse } from "next/server";
import { Address, isAddress } from "viem";
import {
  CONTRACTS,
  ensureDeployerUsdcAndAllowanceUnlocked,
  ensureGasSponsoredUnlocked,
  getDeployerWalletClient,
  publicClient,
  readClaims,
  safeUsdcUnits,
  verifyPrivyUserOwnsAddress,
  withDeployerLock,
  writeClaims,
} from "@/lib/server-chain";
import { MOCK_USDC_ABI } from "@/contracts/abis";

const ONE_TIME_DROP_USDC = 1000;

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address") || "";
  if (!address || !isAddress(address)) {
    return NextResponse.json({ ok: true, claimed: false });
  }
  try {
    const verified = await verifyPrivyUserOwnsAddress(req, address);
    const claims = await readClaims();
    const claimed =
      claims.users.includes(verified.userId) ||
      claims.addresses.includes(address.toLowerCase());
    return NextResponse.json({ ok: true, claimed });
  } catch {
    return NextResponse.json({ ok: true, claimed: false });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { address, gasOnly = false } = body as {
      address?: string;
      gasOnly?: boolean;
    };

    if (!address || !isAddress(address)) {
      return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });
    }

    let authUserId: string;
    try {
      const verified = await verifyPrivyUserOwnsAddress(req, address);
      authUserId = verified.userId;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unauthorized";
      const code = msg.startsWith("Forbidden") ? 403 : 401;
      return NextResponse.json({ error: msg }, { status: code });
    }

    const userAddr = address as Address;
    const addrLower = userAddr.toLowerCase();

    const result = await withDeployerLock(async () => {
      const gasTxHash = await ensureGasSponsoredUnlocked(authUserId, userAddr);
      if (gasOnly) {
        return { ok: true as const, gasTxHash };
      }

      const claims = await readClaims();
      if (claims.users.includes(authUserId) || claims.addresses.includes(addrLower)) {
        return {
          ok: false as const,
          status: 409,
          error: "You have already claimed your one-time 1,000 MockUSDC drop.",
        };
      }

      const amountUnits = safeUsdcUnits(ONE_TIME_DROP_USDC);
      await ensureDeployerUsdcAndAllowanceUnlocked(amountUnits);

      const wallet = getDeployerWalletClient();
      const txHash = await wallet.writeContract({
        address: CONTRACTS.MockUSDC,
        abi: MOCK_USDC_ABI,
        functionName: "transfer",
        args: [userAddr, amountUnits],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });

      const updated = await readClaims();
      if (!updated.users.includes(authUserId)) updated.users.push(authUserId);
      if (!updated.addresses.includes(addrLower)) updated.addresses.push(addrLower);
      await writeClaims(updated);

      return {
        ok: true as const,
        txHash,
        gasTxHash,
        amount: ONE_TIME_DROP_USDC,
      };
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Faucet failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
