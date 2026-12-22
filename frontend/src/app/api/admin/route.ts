import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import {
  CONTRACTS,
  getAuthenticatedUserWallets,
  getDeployerWalletClient,
  publicClient,
  readModeration,
  verifyAdminUser,
  withDeployerLock,
  writeModeration,
} from "@/lib/server-chain";
import { WORK_PAY_ROUTER_ABI } from "@/contracts/abis";

export async function GET(req: NextRequest) {
  const moderation = await readModeration();
  let myStatus: "Active" | "Flagged" | "Banned" = "Active";
  let myReason = "";
  let myTiers: Record<string, { tier: number; score: number }> = {};

  try {
    const { wallets } = await getAuthenticatedUserWallets(req);
    for (const w of wallets) {
      const rec = moderation[w.toLowerCase()];
      if (rec) {
        myStatus = rec.status;
        myReason = rec.reason || "";
        myTiers = rec.tierOverrides || {};
        break;
      }
    }
  } catch {
    // Unauthenticated
  }

  try {
    const email = await verifyAdminUser(req);
    return NextResponse.json({
      ok: true,
      isAdmin: true,
      email,
      moderation,
      myStatus,
      myReason,
      myTiers,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      isAdmin: false,
      myStatus,
      myReason,
      myTiers,
    });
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
    const { action } = body;

    if (action === "resolveDispute") {
      const id = Number(body.milestoneId);
      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({ error: "Invalid milestoneId" }, { status: 400 });
      }

      const txHash = await withDeployerLock(async () => {
        const wc = getDeployerWalletClient();
        const hash = await wc.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "resolveDispute",
          args: [BigInt(id), Boolean(body.releaseToWorker)],
        });
        await publicClient.waitForTransactionReceipt({ hash });
        return hash;
      });

      return NextResponse.json({ ok: true, txHash });
    }

    if (action === "setModeration") {
      const targetAddress = String(body.targetAddress || "").trim();
      const status = String(body.status || "Active") as "Active" | "Flagged" | "Banned";
      const reason = String(body.reason || "").trim().slice(0, 200);
      if (!targetAddress || !isAddress(targetAddress)) {
        return NextResponse.json({ error: "Invalid targetAddress" }, { status: 400 });
      }
      if (!["Active", "Flagged", "Banned"].includes(status)) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }

      const store = await readModeration();
      const key = targetAddress.toLowerCase();
      const prev = store[key] || { status: "Active" };
      store[key] = {
        ...prev,
        status,
        reason,
        updatedAt: new Date().toISOString(),
      };
      await writeModeration(store);
      return NextResponse.json({ ok: true, moderation: store });
    }

    if (action === "setTierScore") {
      const targetAddress = String(body.targetAddress || "").trim();
      const category = Math.min(10, Math.max(0, Number(body.category) || 1));
      const score = Math.min(100, Math.max(0, Number(body.score) || 85));
      const tier = Math.min(3, Math.max(0, Number(body.tier) || (score >= 88 ? 3 : score >= 75 ? 2 : 1)));
      if (!targetAddress || !isAddress(targetAddress)) {
        return NextResponse.json({ error: "Invalid targetAddress" }, { status: 400 });
      }

      const store = await readModeration();
      const key = targetAddress.toLowerCase();
      const prev = store[key] || { status: "Active" };
      store[key] = {
        ...prev,
        tierOverrides: {
          ...(prev.tierOverrides || {}),
          [String(category)]: { tier, score },
        },
        updatedAt: new Date().toISOString(),
      };
      await writeModeration(store);
      return NextResponse.json({ ok: true, moderation: store });
    }

    return NextResponse.json({ error: "Unknown admin action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Admin action failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
