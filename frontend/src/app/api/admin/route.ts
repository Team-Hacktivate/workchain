import { NextRequest, NextResponse } from "next/server";
import {
  CONTRACTS,
  getDeployerWalletClient,
  publicClient,
  verifyAdminUser,
  withDeployerLock,
} from "@/lib/server-chain";
import { WORK_PAY_ROUTER_ABI } from "@/contracts/abis";

export async function GET(req: NextRequest) {
  try {
    const email = await verifyAdminUser(req);
    return NextResponse.json({ ok: true, isAdmin: true, email });
  } catch {
    return NextResponse.json({ ok: true, isAdmin: false });
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifyAdminUser(req);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Forbidden";
    return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
  }

  try {
    const body = await req.json();
    const { action, milestoneId, releaseToWorker } = body;

    if (action === "resolveDispute") {
      const id = Number(milestoneId);
      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({ error: "Invalid milestoneId" }, { status: 400 });
      }

      const txHash = await withDeployerLock(async () => {
        const wc = getDeployerWalletClient();
        const hash = await wc.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "resolveDispute",
          args: [BigInt(id), Boolean(releaseToWorker)],
        });
        await publicClient.waitForTransactionReceipt({ hash });
        return hash;
      });

      return NextResponse.json({ ok: true, txHash });
    }

    return NextResponse.json({ error: "Unknown admin action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Admin action failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
