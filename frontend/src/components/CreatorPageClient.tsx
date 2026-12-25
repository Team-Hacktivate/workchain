"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import {
  Address,
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  isAddress,
  maxUint256,
  parseAbiItem,
  parseUnits,
} from "viem";
import { baseSepolia } from "viem/chains";
import { Heart, ExternalLink, Copy, Check, RefreshCw, ShieldCheck } from "lucide-react";
import addresses from "@/contracts/addresses.json";
import {
  BASE_SEPOLIA_RPC,
  BASESCAN_ADDR_URL,
  BASESCAN_TX_URL,
  MOCK_USDC_ABI,
  WORK_PAY_ROUTER_ABI,
} from "@/contracts/abis";

function shortAddr(a?: string) {
  if (!a || a.length < 10) return a || "";
  return `${a.slice(0, 6)}...${a.slice(-4)}`;
}

export default function CreatorPageClient({ creatorAddress }: { creatorAddress: string }) {
  const { ready, authenticated, login, getAccessToken } = usePrivy();
  const { wallets } = useWallets();

  const validAddress = isAddress(creatorAddress);
  const activeWallet = useMemo(
    () => wallets.find((w) => w.walletClientType === "privy") || wallets[0] || null,
    [wallets]
  );
  const userAddress = (activeWallet?.address as Address | undefined) || undefined;

  const publicClient = useMemo(
    () =>
      createPublicClient({
        chain: baseSepolia,
        transport: http(BASE_SEPOLIA_RPC),
      }),
    []
  );

  const [profile, setProfile] = useState<{
    displayName: string;
    bio: string;
    defaultTipUsdc: number;
  } | null>(null);
  const [totalReceived, setTotalReceived] = useState("0.00");
  const [receipts, setReceipts] = useState<
    Array<{
      txHash: string;
      payer: string;
      amountUsdc: string;
      paymentType: string;
      memo: string;
    }>
  >([]);
  const [myBalance, setMyBalance] = useState("0.00");
  const [tipAmount, setTipAmount] = useState(10);
  const [isSub, setIsSub] = useState(false);
  const [memo, setMemo] = useState("Love your work!");
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: "ok" | "err"; text: string; txHash?: string } | null>(
    null
  );
  const [copied, setCopied] = useState(false);

  const loadCreatorData = useCallback(async () => {
    if (!validAddress) return;
    let storedTips: Array<{
      txHash: string;
      payer: string;
      amountUsdc: string;
      paymentType: string;
      memo: string;
    }> = [];
    try {
      const pRes = await fetch(`/api/creator?address=${creatorAddress}`);
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData.profile) {
          setProfile(pData.profile);
          setTipAmount((prev) => (prev === 10 ? pData.profile.defaultTipUsdc || 10 : prev));
        }
        if (Array.isArray(pData.tips)) {
          storedTips = pData.tips;
        }
      }
    } catch {
      // Ignore
    }

    let chainTips: typeof storedTips = [];
    try {
      const latestBlock = await publicClient.getBlockNumber();
      const fromBlock = latestBlock > BigInt(2000) ? latestBlock - BigInt(2000) : BigInt(0);
      const logs = await publicClient.getLogs({
        address: addresses.WorkPayRouter as Address,
        event: parseAbiItem(
          "event PaymentReceipt(address indexed payer, address indexed recipient, uint256 amount, string paymentType, string memo, uint256 timestamp)"
        ),
        args: { recipient: creatorAddress as Address },
        fromBlock,
        toBlock: "latest",
      });

      chainTips = logs
        .slice()
        .reverse()
        .map((l) => ({
          txHash: l.transactionHash || "",
          payer: l.args.payer || "",
          amountUsdc: Number(formatUnits(l.args.amount || BigInt(0), 6)).toFixed(2),
          paymentType: l.args.paymentType || "TIP",
          memo: l.args.memo || "",
        }));
    } catch {
      // Ignore log error
    }

    const merged: typeof storedTips = [];
    const seen = new Set<string>();
    for (const item of [...chainTips, ...storedTips]) {
      const k = item.txHash.toLowerCase();
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      merged.push(item);
    }
    const total = merged.reduce((acc, r) => acc + (Number(r.amountUsdc) || 0), 0);
    setTotalReceived(total.toFixed(2));
    setReceipts(merged.slice(0, 15));

    if (userAddress) {
      try {
        const bal = await publicClient.readContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "balanceOf",
          args: [userAddress],
        });
        setMyBalance(Number(formatUnits(bal, 6)).toFixed(2));
      } catch {
        // Ignore
      }
    }
  }, [creatorAddress, publicClient, userAddress, validAddress]);

  useEffect(() => {
    loadCreatorData();
  }, [loadCreatorData]);

  const handleSendSupport = async () => {
    if (!authenticated || !activeWallet || !userAddress) {
      login();
      return;
    }
    if (userAddress.toLowerCase() === creatorAddress.toLowerCase()) {
      setStatus({ type: "err", text: "You cannot send a tip to your own address." });
      return;
    }
    const amt = Number(tipAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setStatus({ type: "err", text: "Enter a valid USDC amount." });
      return;
    }

    setBusy(`Sending $${amt} USDC...`);
    setStatus(null);
    try {
      await activeWallet.switchChain(baseSepolia.id);
      const provider = await activeWallet.getEthereumProvider();
      const wc = createWalletClient({
        account: userAddress,
        chain: baseSepolia,
        transport: custom(provider),
      });
      const units = parseUnits(String(amt), 6);
      const allow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.WorkPayRouter as Address],
      });
      if (allow < units) {
        const appHash = await wc.writeContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "approve",
          args: [addresses.WorkPayRouter as Address, maxUint256],
        });
        await publicClient.waitForTransactionReceipt({ hash: appHash });
      }
      const txHash = await wc.writeContract({
        address: addresses.WorkPayRouter as Address,
        abi: WORK_PAY_ROUTER_ABI,
        functionName: isSub ? "subscribe" : "sendTip",
        args: [creatorAddress as Address, units, memo],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });

      try {
        const token = await getAccessToken();
        if (token) {
          await fetch("/api/creator", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: "recordTip",
              txHash,
              payer: userAddress,
              recipient: creatorAddress,
              amountUsdc: amt,
              paymentType: isSub ? "SUBSCRIPTION" : "TIP",
              memo,
            }),
          });
          await fetch("/api/notify", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: "send",
              toAddress: creatorAddress,
              subject: `New ${isSub ? "Subscription" : "Tip"} Received: $${amt} USDC`,
              message: `${shortAddr(userAddress)} sent you $${amt} USDC via your WorkChain Creator Page! Note: "${memo}"`,
            }),
          });
        }
      } catch {
        // Ignore notify error
      }

      await loadCreatorData();
      setStatus({ type: "ok", text: `Sent $${amt} USDC directly to creator!`, txHash });
    } catch (err: unknown) {
      setStatus({ type: "err", text: err instanceof Error ? err.message : "Transfer failed" });
    } finally {
      setBusy(null);
    }
  };

  if (!validAddress) {
    return (
      <div className="min-h-screen bg-[#eef2f7] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center space-y-3">
          <div className="font-bold text-slate-900">Invalid Creator Address</div>
          <Link href="/app" className="inline-block text-xs font-semibold text-blue-700 underline">
            Open WorkChain App
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#eef2f7] text-slate-900">
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <Link href="/" className="font-extrabold text-lg tracking-tight text-slate-900">
            WorkChain <span className="text-xs font-semibold text-pink-600 ml-1">Creator</span>
          </Link>
          <div className="flex items-center gap-3 text-xs">
            {authenticated && userAddress && (
              <span className="px-3 py-1.5 rounded-lg bg-slate-100 font-semibold text-slate-700">
                ${myBalance} USDC
              </span>
            )}
            <Link
              href="/app"
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800"
            >
              Open Full App
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-6 grid md:grid-cols-2 gap-6">
        {/* Creator Profile & Total Received */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-pink-50 text-pink-700 border border-pink-200">
              <ShieldCheck className="w-3.5 h-3.5" /> Verified Creator Page
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(window.location.href).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Link Copied" : "Copy Page Link"}
            </button>
          </div>

          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              {profile?.displayName || `Creator ${shortAddr(creatorAddress)}`}
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              {profile?.bio || "Supporting independent work directly on WorkChain with zero platform cut."}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gradient-to-br from-slate-900 to-slate-800 text-white space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-slate-300 font-semibold">
              Total Support Received Onchain
            </div>
            <div className="text-3xl font-extrabold">${totalReceived} USDC</div>
            <div className="text-[11px] text-slate-300 font-mono flex items-center gap-2 pt-1">
              <span>{shortAddr(creatorAddress)}</span>
              <a
                href={`${BASESCAN_ADDR_URL}${creatorAddress}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-300 hover:underline"
              >
                BaseScan <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Recent Supporters ({receipts.length})
            </div>
            {receipts.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">No tips received yet — be the first!</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {receipts.map((r, i) => (
                  <div
                    key={`${r.txHash}-${i}`}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div className="truncate">
                      <span className="font-bold text-slate-900">${r.amountUsdc}</span>{" "}
                      <span className="text-slate-500">from {shortAddr(r.payer)}</span>
                      {r.memo && <span className="text-slate-500"> · {r.memo}</span>}
                    </div>
                    {r.txHash && (
                      <a
                        href={`${BASESCAN_TX_URL}${r.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-700 font-semibold underline shrink-0 ml-2"
                      >
                        Tx
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Send Tip / Subscription */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4 h-fit">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Heart className="w-5 h-5 text-pink-600" /> Support This Creator
          </h2>
          <p className="text-xs text-slate-600">
            100% of your USDC goes straight to the creator&apos;s wallet with zero platform cut.
          </p>

          <div className="flex gap-2">
            {[5, 10, 25, 50].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTipAmount(preset)}
                className={`flex-1 py-2 rounded-lg text-xs font-bold border transition ${
                  tipAmount === preset
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                ${preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <select
              value={isSub ? "sub" : "tip"}
              onChange={(e) => setIsSub(e.target.value === "sub")}
              className="px-3 py-2.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="tip">One-Time Tip</option>
              <option value="sub">Monthly Subscription</option>
            </select>
            <input
              type="number"
              min={1}
              value={tipAmount}
              onChange={(e) => setTipAmount(Number(e.target.value))}
              className="px-3 py-2.5 rounded-lg border border-slate-300"
            />
          </div>

          <input
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="Say something nice..."
            className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-xs"
          />

          <button
            onClick={handleSendSupport}
            disabled={!ready || !!busy}
            className="w-full py-3 rounded-xl bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <RefreshCw className="w-4 h-4 animate-spin" />}
            {!authenticated ? "Sign In to Tip" : busy || `Send $${tipAmount} USDC`}
          </button>

          {status && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                status.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-rose-50 border-rose-200 text-rose-900"
              }`}
            >
              <div>{status.text}</div>
              {status.txHash && (
                <a
                  href={`${BASESCAN_TX_URL}${status.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono font-bold underline inline-block mt-1"
                >
                  View on BaseScan
                </a>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
