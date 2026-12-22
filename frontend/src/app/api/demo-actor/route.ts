import { NextRequest, NextResponse } from "next/server";
import { Address, isAddress } from "viem";
import {
  CONTRACTS,
  ensureDeployerUsdcAndAllowanceUnlocked,
  getAuthenticatedUserWallets,
  getDeployerAccount,
  getDeployerWalletClient,
  publicClient,
  safeUsdcUnits,
  verifyAdminUser,
  withDeployerLock,
} from "@/lib/server-chain";
import {
  INVOICE_RWA_POOL_ABI,
  WORK_PAY_ROUTER_ABI,
} from "@/contracts/abis";

export async function POST(req: NextRequest) {
  let callerWallets: string[];
  try {
    const auth = await getAuthenticatedUserWallets(req);
    callerWallets = auth.wallets;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unauthorized";
    return NextResponse.json({ error: msg }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { action } = body;
    const account = getDeployerAccount();

    if (action === "signInvoiceEip712") {
      const { workerAddress, faceValueUsdc, assetType = 0, skillCategory = 1 } = body;
      if (!workerAddress || !isAddress(workerAddress)) {
        return NextResponse.json({ error: "Invalid workerAddress" }, { status: 400 });
      }
      if (!callerWallets.includes(workerAddress.toLowerCase())) {
        return NextResponse.json({ error: "Forbidden: wallet mismatch" }, { status: 403 });
      }
      if (workerAddress.toLowerCase() === account.address.toLowerCase()) {
        return NextResponse.json(
          {
            error:
              "Sign in with Email/Google via Privy so your worker wallet is separate from the demo counterparty wallet.",
          },
          { status: 400 }
        );
      }

      const faceValue = safeUsdcUnits(faceValueUsdc);
      const dueDate = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
      const salt = BigInt(Date.now()) * BigInt(1000) + BigInt(Math.floor(Math.random() * 1000));
      const wallet = getDeployerWalletClient();

      const clientSig = await wallet.signTypedData({
        account,
        domain: {
          name: "WorkChainRWA",
          version: "1",
          chainId: CONTRACTS.chainId,
          verifyingContract: CONTRACTS.InvoiceRWAPool,
        },
        types: {
          InvoiceAuth: [
            { name: "worker", type: "address" },
            { name: "client", type: "address" },
            { name: "faceValue", type: "uint256" },
            { name: "dueDate", type: "uint256" },
            { name: "assetType", type: "uint8" },
            { name: "skillCategory", type: "uint8" },
            { name: "salt", type: "uint256" },
          ],
        },
        primaryType: "InvoiceAuth",
        message: {
          worker: workerAddress as Address,
          client: account.address,
          faceValue,
          dueDate,
          assetType: Number(assetType),
          skillCategory: Number(skillCategory),
          salt,
        },
      });

      return NextResponse.json({
        ok: true,
        clientAddress: account.address,
        faceValue: faceValue.toString(),
        dueDate: dueDate.toString(),
        salt: salt.toString(),
        clientSig,
      });
    }

    const result = await withDeployerLock(async () => {
      const wallet = getDeployerWalletClient();

      if (action === "clientCreateMilestone") {
        const { workerAddress, amountUsdc, title } = body;
        if (!workerAddress || !isAddress(workerAddress)) {
          throw new Error("Invalid workerAddress");
        }
        if (!callerWallets.includes(workerAddress.toLowerCase())) {
          throw new Error("Forbidden: wallet mismatch");
        }
        if (workerAddress.toLowerCase() === account.address.toLowerCase()) {
          throw new Error(
            "Sign in with Email/Google via Privy so your worker wallet is separate from the demo client wallet."
          );
        }
        const amount = safeUsdcUnits(amountUsdc);
        await ensureDeployerUsdcAndAllowanceUnlocked(amount, CONTRACTS.WorkPayRouter);

        const txHash = await wallet.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "createMilestone",
          args: [workerAddress as Address, amount, String(title || "Milestone").trim() || "Milestone"],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash, clientAddress: account.address };
      }

      if (action === "clientApproveMilestone") {
        const { milestoneId } = body;
        const m = await publicClient.readContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "milestones",
          args: [BigInt(milestoneId)],
        });
        if (
          !callerWallets.includes(m[0].toLowerCase()) &&
          !callerWallets.includes(m[1].toLowerCase())
        ) {
          throw new Error("Forbidden: not a participant in this milestone");
        }
        const txHash = await wallet.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "approveAndRelease",
          args: [BigInt(milestoneId)],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash };
      }

      if (action === "moderatorResolve") {
        await verifyAdminUser(req);
        const { milestoneId, releaseToWorker } = body;
        const m = await publicClient.readContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "milestones",
          args: [BigInt(milestoneId)],
        });
        if (
          !callerWallets.includes(m[0].toLowerCase()) &&
          !callerWallets.includes(m[1].toLowerCase())
        ) {
          throw new Error("Forbidden: not a participant in this disputed milestone");
        }
        const txHash = await wallet.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "resolveDispute",
          args: [BigInt(milestoneId), Boolean(releaseToWorker)],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash };
      }

      if (action === "investorFundInvoice") {
        const { invoiceId } = body;
        const inv = await publicClient.readContract({
          address: CONTRACTS.InvoiceRWAPool,
          abi: INVOICE_RWA_POOL_ABI,
          functionName: "invoices",
          args: [BigInt(invoiceId)],
        });
        if (!callerWallets.includes(inv[0].toLowerCase())) {
          throw new Error("Forbidden: only the RWA worker can trigger demo funding");
        }
        const adv = inv[4];
        await ensureDeployerUsdcAndAllowanceUnlocked(adv, CONTRACTS.InvoiceRWAPool);

        const txHash = await wallet.writeContract({
          address: CONTRACTS.InvoiceRWAPool,
          abi: INVOICE_RWA_POOL_ABI,
          functionName: "fundInvoice",
          args: [BigInt(invoiceId)],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash, investorAddress: account.address };
      }

      if (action === "clientRepayInvoice") {
        const { invoiceId } = body;
        const inv = await publicClient.readContract({
          address: CONTRACTS.InvoiceRWAPool,
          abi: INVOICE_RWA_POOL_ABI,
          functionName: "invoices",
          args: [BigInt(invoiceId)],
        });
        if (!callerWallets.includes(inv[0].toLowerCase())) {
          throw new Error("Forbidden: only the RWA worker can trigger demo repayment");
        }
        const fv = inv[3];
        await ensureDeployerUsdcAndAllowanceUnlocked(fv, CONTRACTS.InvoiceRWAPool);

        const txHash = await wallet.writeContract({
          address: CONTRACTS.InvoiceRWAPool,
          abi: INVOICE_RWA_POOL_ABI,
          functionName: "repayInvoice",
          args: [BigInt(invoiceId)],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash };
      }

      if (action === "fanTipOrSub") {
        const { creatorAddress, amountUsdc, memo, isSub } = body;
        if (!creatorAddress || !isAddress(creatorAddress)) {
          throw new Error("Invalid creatorAddress");
        }
        if (!callerWallets.includes(creatorAddress.toLowerCase())) {
          throw new Error("Forbidden: wallet mismatch");
        }
        if (creatorAddress.toLowerCase() === account.address.toLowerCase()) {
          throw new Error(
            "Sign in with Email/Google via Privy so your creator wallet is separate from the demo fan wallet."
          );
        }
        const amt = safeUsdcUnits(amountUsdc);
        await ensureDeployerUsdcAndAllowanceUnlocked(amt, CONTRACTS.WorkPayRouter);

        const txHash = await wallet.writeContract({
          address: CONTRACTS.WorkPayRouter,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: isSub ? "subscribe" : "sendTip",
          args: [creatorAddress as Address, amt, String(memo || "Support").trim() || "Support"],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash });
        return { ok: true, txHash, fanAddress: account.address };
      }

      throw new Error("Unknown action");
    });

    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Counterparty action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
