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
  keccak256,
  maxUint256,
  parseAbiItem,
  parseUnits,
  toHex,
} from "viem";
import { baseSepolia } from "viem/chains";
import {
  ShieldCheck,
  Wallet,
  FileText,
  Bot,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Coins,
  ArrowRight,
  Gavel,
  Heart,
  ExternalLink,
  Upload,
  RefreshCw,
  CreditCard,
  Building2,
  LogOut,
  PauseCircle,
  MessageSquare,
  Paperclip,
  Copy,
  Check,
} from "lucide-react";
import addresses from "@/contracts/addresses.json";
import {
  AGENT_VAULT_ABI,
  BASE_SEPOLIA_RPC,
  BASESCAN_ADDR_URL,
  BASESCAN_TX_URL,
  INVOICE_RWA_POOL_ABI,
  MOCK_USDC_ABI,
  WORK_PAY_ROUTER_ABI,
  ZK_VERIFIER_ABI,
} from "@/contracts/abis";

type TabKey = "onboard" | "zk" | "escrow" | "rwa" | "agent";

const PROFESSIONS = [
  { label: "Designer", category: 1 },
  { label: "Developer", category: 2 },
  { label: "Therapist", category: 3 },
  { label: "Tutor", category: 4 },
  { label: "Writer / Consultant", category: 5 },
  { label: "Artist / Creator", category: 6 },
] as const;

const KNOWN_VENDORS = [
  "Figma Pro",
  "OpenAI API",
  "Cloudflare Hosting",
  "SimplePractice EHR",
  "Spotify DistroKit",
];

function vendorNameToAddress(name: string): Address {
  const hash = keccak256(toHex(`workchain-vendor:${name.trim().toLowerCase()}`));
  return `0x${hash.slice(26)}` as Address;
}

const VENDOR_BY_ADDR: Record<string, string> = Object.fromEntries(
  KNOWN_VENDORS.map((v) => [vendorNameToAddress(v).toLowerCase(), v])
);

function shortAddr(a?: string) {
  if (!a || a.length < 10) return a || "";
  return `${a.slice(0, 6)}...${a.slice(-4)}`;
}

function CopyAddress({
  address,
  full = false,
  className = "",
}: {
  address?: string;
  full?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!address) return null;
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${address}`}
      className={`inline-flex items-center gap-1 font-mono hover:text-blue-700 transition cursor-pointer ${className}`}
    >
      <span>{full ? address : shortAddr(address)}</span>
      {copied ? (
        <Check className="w-3 h-3 text-emerald-600 shrink-0" />
      ) : (
        <Copy className="w-3 h-3 opacity-60 hover:opacity-100 shrink-0" />
      )}
    </button>
  );
}

function tierName(t: number) {
  if (t >= 3) return "Gold (Tier 3)";
  if (t === 2) return "Silver (Tier 2)";
  if (t === 1) return "Bronze (Tier 1)";
  return "Unverified (Tier 0)";
}

const MILESTONE_STATUS = ["Funded", "Submitted", "Disputed", "Released", "Refunded"] as const;
const INVOICE_STATUS = ["Listed", "Funded", "Repaid", "Defaulted", "Cancelled"] as const;
const REQ_STATUS = ["Pending", "Approved", "Rejected"] as const;

function WorkChainLogo() {
  return (
    <svg width="34" height="34" viewBox="0 0 52 52" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="52" height="52" rx="12" fill="#0f172a" />
      <rect x="12" y="15" width="9" height="22" rx="4.5" transform="rotate(-14 12 15)" fill="#ffffff" />
      <rect x="21.5" y="16" width="9" height="21" rx="4.5" transform="rotate(14 21.5 16)" fill="#3b82f6" />
      <rect x="31" y="13" width="9" height="24" rx="4.5" transform="rotate(14 31 13)" fill="#ffffff" />
    </svg>
  );
}

interface OnchainMilestone {
  id: number;
  client: Address;
  worker: Address;
  amountUnits: bigint;
  amountUsdc: string;
  title: string;
  deliverableUri: string;
  status: (typeof MILESTONE_STATUS)[number];
}

interface OnchainInvoice {
  id: number;
  worker: Address;
  client: Address;
  investor: Address;
  faceValueUnits: bigint;
  advanceUnits: bigint;
  reserveUnits: bigint;
  dueDate: number;
  discountBps: number;
  assetType: number;
  skillCategory: number;
  status: (typeof INVOICE_STATUS)[number];
}

interface OnchainPendingReq {
  id: number;
  vaultOwner: Address;
  vendor: Address;
  vendorLabel: string;
  amountUsdc: string;
  purpose: string;
  status: (typeof REQ_STATUS)[number];
}

export default function WorkChainApp() {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useWallets();

  const [roleMode, setRoleMode] = useState<"worker" | "client" | "admin">("worker");
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("onboard");
  const [clientTab, setClientTab] = useState<"talent" | "hire" | "invest" | "support">("talent");
  const [busy, setBusy] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: "ok" | "err" | "info";
    text: string;
    txHash?: string;
  } | null>(null);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = setTimeout(() => {
      setStatusBanner(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [statusBanner]);

  // Ramp Coming Soon Modal ("onramp" | "offramp" | null)
  const [rampModal, setRampModal] = useState<"onramp" | "offramp" | null>(null);
  const [dropClaimed, setDropClaimed] = useState(false);

  // Client <-> Worker <-> Admin Milestone Chat
  const [chats, setChats] = useState<
    Record<
      string,
      Array<{
        id: string;
        milestoneId: number;
        senderAddress: string;
        role: "Client" | "Worker" | "Admin";
        text: string;
        mediaUrl?: string;
        mediaName?: string;
        mediaType?: string;
        sentAt: string;
      }>
    >
  >({});
  const [openChatId, setOpenChatId] = useState<number | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatFile, setChatFile] = useState<File | null>(null);
  const [chatBusy, setChatBusy] = useState(false);

  // Admin Moderation & Tier Overrides
  const [moderationMap, setModerationMap] = useState<
    Record<
      string,
      {
        status: "Active" | "Flagged" | "Banned";
        reason?: string;
        updatedAt?: string;
        tierOverrides?: Record<string, { tier: number; score: number }>;
      }
    >
  >({});
  const [myModStatus, setMyModStatus] = useState<"Active" | "Flagged" | "Banned">("Active");
  const [myModReason, setMyModReason] = useState("");
  const [modTargetAddr, setModTargetAddr] = useState("");
  const [modReason, setModReason] = useState("");
  const [modCategory, setModCategory] = useState(1);
  const [modTier, setModTier] = useState(2);
  const [modScore, setModScore] = useState(85);

  // Creator Page Profile & Link Builder
  const [creatorName, setCreatorName] = useState("");
  const [creatorBio, setCreatorBio] = useState("");
  const [creatorDefaultTip, setCreatorDefaultTip] = useState(10);
  const [creatorLinkCopied, setCreatorLinkCopied] = useState(false);

  const notifyUser = (toAddress: string, subject: string, message: string) => {
    if (!toAddress || !authenticated) return;
    authFetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send", toAddress, subject, message }),
    }).catch(() => {});
  };

  const handleSaveCreatorProfile = async () => {
    if (!userAddress) return;
    setBusy("Saving your creator tip page...");
    try {
      const res = await authFetch("/api/creator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: userAddress,
          displayName: creatorName,
          bio: creatorBio,
          defaultTipUsdc: creatorDefaultTip,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save creator page");
      setStatusBanner({
        type: "ok",
        text: "Creator page saved! Share your link with fans.",
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Save failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAdminSetModeration = async (
    targetAddress: string,
    status: "Active" | "Flagged" | "Banned",
    reason?: string
  ) => {
    if (!isAddress(targetAddress)) {
      setStatusBanner({ type: "err", text: "Enter a valid 0x user address" });
      return;
    }
    setBusy(`Updating user status to ${status}...`);
    try {
      const res = await authFetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setModeration", targetAddress, status, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update user");
      if (data.moderation) setModerationMap(data.moderation);
      setStatusBanner({
        type: "ok",
        text: `${shortAddr(targetAddress)} marked as ${status}.`,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Moderation update failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAdminSetTierScore = async () => {
    if (!isAddress(modTargetAddr)) {
      setStatusBanner({ type: "err", text: "Enter a valid 0x user address" });
      return;
    }
    setBusy(`Assigning Tier ${modTier} (${modScore}/100) to ${shortAddr(modTargetAddr)}...`);
    try {
      const res = await authFetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "setTierScore",
          targetAddress: modTargetAddr,
          category: modCategory,
          tier: modTier,
          score: modScore,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to assign tier");
      if (data.moderation) setModerationMap(data.moderation);
      setStatusBanner({
        type: "ok",
        text: `Assigned ${tierName(modTier)} (${modScore}/100) to ${shortAddr(modTargetAddr)}.`,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Tier assignment failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAdminResolveDispute = async (milestoneId: number, releaseToWorker: boolean) => {
    setBusy(
      releaseToWorker
        ? `Admin resolving #${milestoneId}: releasing to worker...`
        : `Admin resolving #${milestoneId}: refunding client...`
    );
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolveDispute", milestoneId, releaseToWorker }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Admin action failed");
      await refreshChainData();
      const target = milestones.find((m) => m.id === milestoneId);
      if (target) {
        notifyUser(
          target.worker,
          `Dispute Resolved on #${milestoneId}`,
          releaseToWorker
            ? `Moderator released $${target.amountUsdc} USDC to your wallet for "${target.title}".`
            : `Moderator refunded $${target.amountUsdc} USDC to the client for "${target.title}".`
        );
        notifyUser(
          target.client,
          `Dispute Resolved on #${milestoneId}`,
          releaseToWorker
            ? `Moderator released $${target.amountUsdc} USDC to the worker for "${target.title}".`
            : `Moderator refunded $${target.amountUsdc} USDC to your wallet for "${target.title}".`
        );
      }
      setStatusBanner({
        type: "ok",
        text: `Dispute #${milestoneId} resolved (${releaseToWorker ? "Paid Worker" : "Refunded Client"})!`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Admin resolution failed",
      });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!openChatId) return;
    const poll = setInterval(async () => {
      try {
        const res = await authFetch(`/api/chat?milestoneId=${openChatId}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.messages)) {
            setChats((prev) => ({ ...prev, [String(openChatId)]: data.messages }));
          }
        }
      } catch {
        // Ignore poll error
      }
    }, 5000);
    return () => clearInterval(poll);
  }, [openChatId]);

  // Choose Privy embedded wallet first, fallback to any connected wallet
  const activeWallet = useMemo(() => {
    if (!wallets.length) return null;
    return wallets.find((w) => w.walletClientType === "privy") || wallets[0];
  }, [wallets]);

  const userAddress = (activeWallet?.address as Address | undefined) || undefined;

  useEffect(() => {
    if (!authenticated || !userAddress) {
      setIsAdmin(false);
      return;
    }
    const email = user?.email?.address || user?.google?.email;
    const regKey = `wc_email_reg_${userAddress.toLowerCase()}`;
    if (email && (typeof window === "undefined" || localStorage.getItem(regKey) !== email)) {
      authFetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "register", address: userAddress, email }),
      })
        .then((r) => {
          if (r.ok && typeof window !== "undefined") localStorage.setItem(regKey, email);
        })
        .catch(() => {});
    }
    fetch(`/api/creator?address=${userAddress}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.profile) {
          setCreatorName(d.profile.displayName || "");
          setCreatorBio(d.profile.bio || "");
          setCreatorDefaultTip(d.profile.defaultTipUsdc || 10);
        }
      })
      .catch(() => {});
    authFetch(`/api/faucet?address=${userAddress}`)
      .then((r) => r.json())
      .then((d) => setDropClaimed(Boolean(d?.claimed)))
      .catch(() => {});
    authFetch("/api/admin")
      .then((r) => r.json())
      .then((d) => {
        setIsAdmin(Boolean(d?.isAdmin));
        if (d?.moderation) setModerationMap(d.moderation);
        if (d?.myStatus) setMyModStatus(d.myStatus);
        if (d?.myReason) setMyModReason(d.myReason);
      })
      .catch(() => setIsAdmin(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, userAddress, user?.email?.address, user?.google?.email]);

  const publicClient = useMemo(
    () =>
      createPublicClient({
        chain: baseSepolia,
        transport: http(BASE_SEPOLIA_RPC),
      }),
    []
  );

  // Live Onchain State
  const [usdcBalance, setUsdcBalance] = useState<string>("0.00");
  const [verifiedTiers, setVerifiedTiers] = useState<Record<number, number>>({});
  const [milestones, setMilestones] = useState<OnchainMilestone[]>([]);
  const [invoices, setInvoices] = useState<OnchainInvoice[]>([]);
  const [vaultState, setVaultState] = useState<{
    agent: Address;
    balanceUsdc: string;
    perTxUsdc: string;
    dailyLimitUsdc: string;
    thresholdUsdc: string;
    dailySpentUsdc: string;
    configured: boolean;
  } | null>(null);
  const [allowlistMap, setAllowlistMap] = useState<Record<string, boolean>>({});
  const [pendingReqs, setPendingReqs] = useState<OnchainPendingReq[]>([]);
  const [onchainReceipts, setOnchainReceipts] = useState<
    {
      txHash: string;
      payer: string;
      recipient: string;
      amountUsdc: string;
      paymentType: string;
      memo: string;
    }[]
  >([]);

  // Client / Investor Talent Lookup state
  const [lookupAddr, setLookupAddr] = useState("");
  const [lookupTiers, setLookupTiers] = useState<Record<number, number> | null>(null);
  const [lookupCheckedAddr, setLookupCheckedAddr] = useState("");

  // Job Board state
  const [jobs, setJobs] = useState<
    {
      id: string;
      title: string;
      category: number;
      categoryLabel: string;
      budgetUsdc: number;
      minTier: number;
      description: string;
      clientAddress: string;
      status: "Open" | "Hired";
      applicants: { address: string; tier: number; note: string; appliedAt: string }[];
      createdAt: string;
    }[]
  >([]);
  const [newJobTitle, setNewJobTitle] = useState("Landing Page & Design System");
  const [newJobCatIdx, setNewJobCatIdx] = useState(0);
  const [newJobBudget, setNewJobBudget] = useState(500);
  const [newJobMinTier, setNewJobMinTier] = useState(1);
  const [newJobDesc, setNewJobDesc] = useState("Looking for a verified designer to build a clean UI.");
  const [applyNote, setApplyNote] = useState("Available immediately with verified portfolio.");

  // Tab 2 (AI Vet & ZK) state
  const [selectedProfIdx, setSelectedProfIdx] = useState(0);
  const [q1, setQ1] = useState(
    "Delivered 12+ cross-border client projects with measurable conversion and retention gains."
  );
  const [q2, setQ2] = useState(
    "Follow strict quality checklists, original source-file verification, and accessible standards."
  );
  const [q3, setQ3] = useState(
    "Every milestone includes documented deliverables, async video walkthroughs, and revision support."
  );
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [cvText, setCvText] = useState("");
  const [lastVetResult, setLastVetResult] = useState<{
    score: number;
    tier: number;
    feedback: string;
    commitment: string;
    nullifier: string;
    issuer: string;
    txHash: string;
  } | null>(null);

  // Tab 3 (Escrow & Tips) state
  const [msTitle, setMsTitle] = useState("Product Redesign & Component System");
  const [msAmount, setMsAmount] = useState(400);
  const [customWorker, setCustomWorker] = useState("");
  const [deliverableNote, setDeliverableNote] = useState("Completed Figma system + specs");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [tipRecipient, setTipRecipient] = useState("");
  const [tipAmount, setTipAmount] = useState(25);
  const [tipMemo, setTipMemo] = useState("Loved your latest release!");
  const [tipIsSub, setTipIsSub] = useState(false);

  // Tab 4 (RWA Pool) state
  const [rwaType, setRwaType] = useState<0 | 1>(0);
  const [rwaFaceValue, setRwaFaceValue] = useState(1000);

  // Tab 5 (AI Ops Agent) state
  const [depositAmount, setDepositAmount] = useState(300);
  const [withdrawAmount, setWithdrawAmount] = useState(100);
  const [agentPrompt, setAgentPrompt] = useState(
    "Pay $25 to Figma Pro for our monthly design seat"
  );
  const [agentVendor, setAgentVendor] = useState("Figma Pro");
  const [agentAmount, setAgentAmount] = useState(25);
  const [agentPurpose, setAgentPurpose] = useState("Monthly tool subscription");

  const getAccessTokenRef = React.useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;

  const authFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const token = await getAccessTokenRef.current();
    const headers = new Headers(init.headers);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(url, { ...init, headers });
  }, []);

  const safeClientUsdcUnits = (val: number | string, minUsdc = 0.000001): bigint => {
    const num = Number(val);
    if (!Number.isFinite(num) || num < minUsdc) {
      throw new Error(`Amount must be at least $${minUsdc} USDC`);
    }
    return parseUnits(num.toFixed(6), 6);
  };

  const getWalletClient = useCallback(async () => {
    if (!activeWallet || !userAddress) {
      throw new Error("Sign in first to create or connect your wallet");
    }
    await activeWallet.switchChain(baseSepolia.id);
    const provider = await activeWallet.getEthereumProvider();
    // Ensure gas is sponsored silently before user tx
    await authFetch("/api/faucet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: userAddress, gasOnly: true }),
    });
    return createWalletClient({
      account: userAddress,
      chain: baseSepolia,
      transport: custom(provider),
    });
  }, [activeWallet, userAddress, authFetch]);

  const refreshChainData = useCallback(async () => {
    try {
      if (!userAddress) {
        setUsdcBalance("0.00");
        setVerifiedTiers({});
        setVaultState(null);
        setAllowlistMap({});
        setLastVetResult(null);
        setDropClaimed(false);
      } else {
        const bal = await publicClient.readContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "balanceOf",
          args: [userAddress],
        });
        setUsdcBalance(Number(formatUnits(bal, 6)).toFixed(2));

        // Read verified ZK tiers across categories 1..6
        const tierEntries = await Promise.all(
          PROFESSIONS.map(async (p) => {
            const t = await publicClient.readContract({
              address: addresses.ZKCredentialVerifier as Address,
              abi: ZK_VERIFIER_ABI,
              functionName: "verifiedTier",
              args: [userAddress, p.category],
            });
            return [p.category, Number(t)] as const;
          })
        );
        setVerifiedTiers(Object.fromEntries(tierEntries));

        // Read user's AgentGuardrailVault
        const v = await publicClient.readContract({
          address: addresses.AgentGuardrailVault as Address,
          abi: AGENT_VAULT_ABI,
          functionName: "vaults",
          args: [userAddress],
        });
        setVaultState({
          agent: v[0],
          balanceUsdc: Number(formatUnits(v[1], 6)).toFixed(2),
          perTxUsdc: Number(formatUnits(v[2], 6)).toFixed(0),
          dailyLimitUsdc: Number(formatUnits(v[3], 6)).toFixed(0),
          thresholdUsdc: Number(formatUnits(v[4], 6)).toFixed(0),
          dailySpentUsdc: Number(formatUnits(v[5], 6)).toFixed(2),
          configured: v[2] > BigInt(0),
        });

        const allowEntries = await Promise.all(
          KNOWN_VENDORS.map(async (name) => {
            const vAddr = vendorNameToAddress(name);
            const ok = await publicClient.readContract({
              address: addresses.AgentGuardrailVault as Address,
              abi: AGENT_VAULT_ABI,
              functionName: "allowlistedVendors",
              args: [userAddress, vAddr],
            });
            return [name, ok] as const;
          })
        );
        setAllowlistMap(Object.fromEntries(allowEntries));
      }

      // Read Milestones (latest up to 15)
      const nextMs = Number(
        await publicClient.readContract({
          address: addresses.WorkPayRouter as Address,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "nextMilestoneId",
        })
      );
      const msIds: number[] = [];
      for (let i = nextMs - 1; i >= Math.max(1, nextMs - 15); i--) msIds.push(i);
      const msList = await Promise.all(
        msIds.map(async (id) => {
          const m = await publicClient.readContract({
            address: addresses.WorkPayRouter as Address,
            abi: WORK_PAY_ROUTER_ABI,
            functionName: "milestones",
            args: [BigInt(id)],
          });
          return {
            id,
            client: m[0],
            worker: m[1],
            amountUnits: m[2],
            amountUsdc: Number(formatUnits(m[2], 6)).toFixed(2),
            title: m[3],
            deliverableUri: m[4],
            status: MILESTONE_STATUS[m[5]] || "Funded",
          };
        })
      );
      setMilestones(msList);

      // Read Invoices (latest up to 15)
      const nextInv = Number(
        await publicClient.readContract({
          address: addresses.InvoiceRWAPool as Address,
          abi: INVOICE_RWA_POOL_ABI,
          functionName: "nextInvoiceId",
        })
      );
      const invIds: number[] = [];
      for (let i = nextInv - 1; i >= Math.max(1, nextInv - 15); i--) invIds.push(i);
      const invList = await Promise.all(
        invIds.map(async (id) => {
          const inv = await publicClient.readContract({
            address: addresses.InvoiceRWAPool as Address,
            abi: INVOICE_RWA_POOL_ABI,
            functionName: "invoices",
            args: [BigInt(id)],
          });
          return {
            id,
            worker: inv[0],
            client: inv[1],
            investor: inv[2],
            faceValueUnits: inv[3],
            advanceUnits: inv[4],
            reserveUnits: inv[5],
            dueDate: Number(inv[6]),
            discountBps: Number(inv[7]),
            assetType: Number(inv[8]),
            skillCategory: Number(inv[9]),
            status: INVOICE_STATUS[inv[10]] || "Listed",
          };
        })
      );
      setInvoices(invList);

      // Read Pending Agent Requests (only when signed in)
      if (!userAddress) {
        setPendingReqs([]);
      } else {
        const nextReq = Number(
          await publicClient.readContract({
            address: addresses.AgentGuardrailVault as Address,
            abi: AGENT_VAULT_ABI,
            functionName: "nextRequestId",
          })
        );
        const reqIds: number[] = [];
        for (let i = nextReq - 1; i >= Math.max(1, nextReq - 20); i--) reqIds.push(i);
        const reqList = await Promise.all(
          reqIds.map(async (id) => {
            const r = await publicClient.readContract({
              address: addresses.AgentGuardrailVault as Address,
              abi: AGENT_VAULT_ABI,
              functionName: "pendingRequests",
              args: [BigInt(id)],
            });
            return {
              id,
              vaultOwner: r[0],
              vendor: r[1],
              vendorLabel: VENDOR_BY_ADDR[r[1].toLowerCase()] || shortAddr(r[1]),
              amountUsdc: Number(formatUnits(r[2], 6)).toFixed(2),
              purpose: r[3],
              status: REQ_STATUS[r[4]] || "Pending",
            };
          })
        );
        setPendingReqs(
          reqList.filter((r) => r.vaultOwner.toLowerCase() === userAddress.toLowerCase())
        );
      }

      // Read recent PaymentReceipt events on Base Sepolia + persisted Redis tips
      let chainReceipts: typeof onchainReceipts = [];
      try {
        const latestBlock = await publicClient.getBlockNumber();
        const fromBlock = latestBlock > BigInt(2000) ? latestBlock - BigInt(2000) : BigInt(0);
        const logs = await publicClient.getLogs({
          address: addresses.WorkPayRouter as Address,
          event: parseAbiItem(
            "event PaymentReceipt(address indexed payer, address indexed recipient, uint256 amount, string paymentType, string memo, uint256 timestamp)"
          ),
          fromBlock,
          toBlock: "latest",
        });
        chainReceipts = logs
          .slice(-20)
          .reverse()
          .map((l) => ({
            txHash: l.transactionHash || "",
            payer: l.args.payer || "",
            recipient: l.args.recipient || "",
            amountUsdc: Number(formatUnits(l.args.amount || BigInt(0), 6)).toFixed(2),
            paymentType: l.args.paymentType || "PAYMENT",
            memo: l.args.memo || "",
          }));
      } catch {
        // Ignore log range limits on public RPC
      }

      let storedTips: typeof onchainReceipts = [];
      try {
        const tRes = await fetch("/api/creator");
        if (tRes.ok) {
          const tData = await tRes.json();
          if (Array.isArray(tData.tips)) storedTips = tData.tips;
        }
      } catch {
        // Ignore
      }

      const mergedReceipts: typeof onchainReceipts = [];
      const seenHashes = new Set<string>();
      for (const item of [...chainReceipts, ...storedTips]) {
        const h = (item.txHash || "").toLowerCase();
        if (h && seenHashes.has(h)) continue;
        if (h) seenHashes.add(h);
        mergedReceipts.push(item);
      }
      setOnchainReceipts(mergedReceipts.slice(0, 50));

      try {
        const cRes = await authFetch("/api/chat");
        if (cRes.ok) {
          const cData = await cRes.json();
          if (cData.chats && typeof cData.chats === "object") setChats(cData.chats);
        }
      } catch {
        // Ignore chat fetch error
      }

      try {
        const jRes = await fetch("/api/jobs");
        if (jRes.ok) {
          const jData = await jRes.json();
          if (Array.isArray(jData.jobs)) setJobs(jData.jobs);
        }
      } catch {
        // Ignore jobs fetch error
      }
    } catch (e) {
      console.error("Chain refresh error:", e);
    }
  }, [publicClient, userAddress]);

  useEffect(() => {
    refreshChainData();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        refreshChainData();
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [refreshChainData]);

  // Auto-sponsor gas on login
  useEffect(() => {
    if (authenticated && userAddress) {
      authFetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: userAddress, gasOnly: true }),
      }).catch(() => {});
    }
  }, [authenticated, userAddress, authFetch]);

  // --- ACTIONS ---

  const handleFaucet = async (amount = 1000, label = "Claiming one-time 1,000 MockUSDC drop...") => {
    if (!userAddress || dropClaimed) return;
    setBusy(label);
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: userAddress, amount }),
      });
      const data = await res.json();
      if (res.status === 409) {
        setDropClaimed(true);
        setStatusBanner({
          type: "info",
          text: data.error || "You have already claimed your one-time 1,000 MockUSDC drop.",
        });
        return;
      }
      if (!res.ok) throw new Error(data.error || "Faucet failed");
      setDropClaimed(true);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Claimed your one-time $${data.amount} MockUSDC drop on Base Sepolia (gas sponsored)!`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Faucet error",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAiVetAndVerifyOnchain = async () => {
    if (!userAddress) return;
    if (!cvFile && !cvText.trim()) {
      setStatusBanner({
        type: "err",
        text: "Please upload your CV / Resume (PDF, image, or TXT) or paste your CV summary first.",
      });
      return;
    }
    const prof = PROFESSIONS[selectedProfIdx];
    setBusy("Evaluating your CV & answers for your private verification...");
    setStatusBanner(null);
    try {
      let cvBase64: string | undefined;
      let cvMimeType: string | undefined;
      let cvFileName: string | undefined;
      let parsedCvText = cvText.trim();

      if (cvFile) {
        if (cvFile.size > 3 * 1024 * 1024) {
          throw new Error("CV file must be 3 MB or smaller");
        }
        cvFileName = cvFile.name;
        cvMimeType = cvFile.type;
        if (cvFile.type.startsWith("text/") || /\.(txt|md)$/i.test(cvFile.name)) {
          parsedCvText = (await cvFile.text()).slice(0, 4000);
        } else {
          const buf = await cvFile.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = "";
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          cvBase64 = btoa(bin);
        }
      }

      const res = await authFetch("/api/vet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userAddress,
          profession: prof.label,
          category: prof.category,
          answers: [q1, q2, q3],
          cvText: parsedCvText,
          cvFileName,
          cvMimeType,
          cvBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Vetting failed");

      const currentTier = verifiedTiers[prof.category] || 0;
      if (data.tier <= currentTier) {
        setStatusBanner({
          type: "info",
          text: `Skill score: ${data.score}/100 (Tier ${data.tier}). You already hold ${tierName(currentTier)} for ${prof.label}. ${data.feedback}`,
        });
        setBusy(null);
        return;
      }

      setBusy("Saving your verified badge...");
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.ZKCredentialVerifier as Address,
        abi: ZK_VERIFIER_ABI,
        functionName: "verifyCredentialProof",
        args: [
          data.commitment as `0x${string}`,
          Number(data.category),
          Number(data.tier),
          BigInt(data.expiry),
          data.nullifier as `0x${string}`,
          data.issuer as Address,
          data.issuerSig as `0x${string}`,
          [BigInt(data.proofA[0]), BigInt(data.proofA[1])],
          [BigInt(data.proofB[0]), BigInt(data.proofB[1])],
        ],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();

      setLastVetResult({
        score: data.score,
        tier: data.tier,
        feedback: data.feedback,
        commitment: data.commitment,
        nullifier: data.nullifier,
        issuer: data.issuer,
        txHash,
      });
      setStatusBanner({
        type: "ok",
        text: `ZK Credential verified on Base Sepolia: ${tierName(data.tier)} in ${prof.label}!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "ZK verification failed",
      });
    } finally {
      setBusy(null);
    }
  };

  // Tab 3 actions
  const handleCounterpartyLockEscrow = async () => {
    if (!userAddress) return;
    setBusy("Counterparty client locking upfront USDC escrow on Base Sepolia...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clientCreateMilestone",
          workerAddress: userAddress,
          amountUsdc: msAmount,
          title: msTitle,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Client locked $${msAmount} USDC in WorkPayRouter escrow for you!`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Escrow lock failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleLockEscrowAsClient = async () => {
    if (!userAddress || !isAddress(customWorker)) {
      setStatusBanner({ type: "err", text: "Enter a valid worker 0x address" });
      return;
    }
    setBusy("Approving & locking USDC milestone escrow from your wallet...");
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const units = safeClientUsdcUnits(msAmount);
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.WorkPayRouter as Address],
      });
      if (curAllow < units) {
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
        functionName: "createMilestone",
        args: [customWorker as Address, units, msTitle],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Locked $${msAmount} USDC milestone escrow on Base Sepolia!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Escrow failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitDeliverable = async (milestoneId: number) => {
    setBusy("Uploading deliverable & submitting work...");
    setStatusBanner(null);
    try {
      let ipfsRes: Response;
      if (selectedFile) {
        const fd = new FormData();
        fd.append("file", selectedFile);
        ipfsRes = await authFetch("/api/ipfs", { method: "POST", body: fd });
      } else {
        ipfsRes = await authFetch("/api/ipfs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ note: deliverableNote }),
        });
      }
      const ipfsData = await ipfsRes.json();
      if (!ipfsRes.ok) throw new Error(ipfsData.error || "IPFS upload failed");

      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.WorkPayRouter as Address,
        abi: WORK_PAY_ROUTER_ABI,
        functionName: "submitWork",
        args: [BigInt(milestoneId), ipfsData.uri],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      setSelectedFile(null);
      await refreshChainData();
      const targetMs = milestones.find((m) => m.id === milestoneId);
      if (targetMs) {
        notifyUser(
          targetMs.client,
          `Work Submitted on #${milestoneId}: ${targetMs.title}`,
          `Your worker submitted a deliverable for "${targetMs.title}" ($${targetMs.amountUsdc} USDC). Review it on WorkChain to approve & release payment.`
        );
      }
      setStatusBanner({
        type: "ok",
        text: "Deliverable uploaded & submitted!",
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Submit work failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRaiseDispute = async (milestoneId: number, mClient: Address) => {
    setBusy("Raising onchain dispute...");
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.WorkPayRouter as Address,
        abi: WORK_PAY_ROUTER_ABI,
        functionName: "raiseDispute",
        args: [
          BigInt(milestoneId),
          userAddress?.toLowerCase() === mClient.toLowerCase()
            ? "Client requested refund review"
            : "Client stalled approval after IPFS delivery",
        ],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      const targetMs = milestones.find((m) => m.id === milestoneId);
      notifyUser(
        "ADMIN",
        `Dispute Raised on Milestone #${milestoneId}`,
        `A dispute was raised on milestone #${milestoneId}${targetMs ? ` ("${targetMs.title}", $${targetMs.amountUsdc} USDC)` : ""}. Open the Admin tab on WorkChain to review and resolve.`
      );
      if (targetMs) {
        const counterparty =
          userAddress?.toLowerCase() === targetMs.client.toLowerCase()
            ? targetMs.worker
            : targetMs.client;
        notifyUser(
          counterparty,
          `Dispute Raised on #${milestoneId}`,
          `A dispute was raised on "${targetMs.title}" ($${targetMs.amountUsdc} USDC). A moderator will review the milestone.`
        );
      }
      setStatusBanner({
        type: "ok",
        text: `Milestone #${milestoneId} marked Disputed on Base Sepolia.`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Dispute failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClientApproveMilestone = async (m: OnchainMilestone) => {
    setBusy("Approving & releasing milestone escrow...");
    setStatusBanner(null);
    try {
      let txHash: string;
      if (userAddress && m.client.toLowerCase() === userAddress.toLowerCase()) {
        const wc = await getWalletClient();
        txHash = await wc.writeContract({
          address: addresses.WorkPayRouter as Address,
          abi: WORK_PAY_ROUTER_ABI,
          functionName: "approveAndRelease",
          args: [BigInt(m.id)],
        });
        await publicClient.waitForTransactionReceipt({ hash: txHash as `0x${string}` });
      } else {
        const res = await authFetch("/api/demo-actor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "clientApproveMilestone", milestoneId: m.id }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        txHash = data.txHash;
      }
      await refreshChainData();
      notifyUser(
        m.worker,
        `Payment Released: $${m.amountUsdc} USDC`,
        `Your client approved "${m.title}" (#${m.id}) and released $${m.amountUsdc} USDC to your wallet.`
      );
      setStatusBanner({
        type: "ok",
        text: `Milestone #${m.id} approved & $${m.amountUsdc} USDC released!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Release failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleModeratorResolve = async (milestoneId: number, releaseToWorker: boolean) => {
    setBusy("Moderator resolving dispute on Base Sepolia...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "moderatorResolve", milestoneId, releaseToWorker }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: releaseToWorker
          ? `Moderator verified work & released escrow to worker!`
          : `Moderator refunded escrow to client.`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Moderator action failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleReceiveFanTip = async () => {
    if (!userAddress) return;
    setBusy("Fan sending gasless USDC payment on Base Sepolia...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "fanTipOrSub",
          creatorAddress: userAddress,
          amountUsdc: tipAmount,
          memo: tipMemo,
          isSub: tipIsSub,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Received $${tipAmount} USDC ${tipIsSub ? "Subscription" : "Fan Tip"} on Base Sepolia!`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Tip failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSendTipFromWallet = async () => {
    if (!isAddress(tipRecipient)) {
      setStatusBanner({ type: "err", text: "Enter a valid creator 0x address" });
      return;
    }
    if (userAddress && tipRecipient.toLowerCase() === userAddress.toLowerCase()) {
      setStatusBanner({ type: "err", text: "You cannot send a tip to your own address" });
      return;
    }
    setBusy("Sending USDC tip/subscription from your wallet...");
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const units = safeClientUsdcUnits(tipAmount);
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress!, addresses.WorkPayRouter as Address],
      });
      if (curAllow < units) {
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
        functionName: tipIsSub ? "subscribe" : "sendTip",
        args: [tipRecipient as Address, units, tipMemo],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      authFetch("/api/creator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordTip",
          txHash,
          payer: userAddress,
          recipient: tipRecipient,
          amountUsdc: tipAmount,
          paymentType: tipIsSub ? "SUBSCRIPTION" : "TIP",
          memo: tipMemo,
        }),
      }).catch(() => {});
      await refreshChainData();
      notifyUser(
        tipRecipient,
        `New ${tipIsSub ? "Subscription" : "Tip"} Received: $${tipAmount} USDC`,
        `${shortAddr(userAddress || "")} sent you $${tipAmount} USDC on WorkChain! Note: "${tipMemo}"`
      );
      setOnchainReceipts((prev) => {
        if (prev.some((r) => r.txHash === txHash)) return prev;
        return [
          {
            txHash,
            payer: userAddress || "",
            recipient: tipRecipient,
            amountUsdc: Number(tipAmount).toFixed(2),
            paymentType: tipIsSub ? "SUBSCRIPTION" : "TIP",
            memo: tipMemo,
          },
          ...prev,
        ].slice(0, 12);
      });
      setStatusBanner({
        type: "ok",
        text: `Sent $${tipAmount} USDC on Base Sepolia!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Send failed",
      });
    } finally {
      setBusy(null);
    }
  };

  // Tab 4 actions (Invoice & Royalty RWA)
  const handleMintInvoiceRwa = async () => {
    if (!userAddress) return;
    if (!Number.isFinite(Number(rwaFaceValue)) || Number(rwaFaceValue) < 1) {
      setStatusBanner({ type: "err", text: "Face value must be at least $1 USDC" });
      return;
    }
    const cat = PROFESSIONS[selectedProfIdx].category;
    setBusy("Requesting client EIP-712 authorization & minting RWA NFT on Base Sepolia...");
    setStatusBanner(null);
    try {
      const sigRes = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signInvoiceEip712",
          workerAddress: userAddress,
          faceValueUsdc: rwaFaceValue,
          assetType: rwaType,
          skillCategory: cat,
        }),
      });
      const sigData = await sigRes.json();
      if (!sigRes.ok) throw new Error(sigData.error);

      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.InvoiceRWAPool as Address,
        abi: INVOICE_RWA_POOL_ABI,
        functionName: "mintAndListInvoice",
        args: [
          sigData.clientAddress as Address,
          BigInt(sigData.faceValue),
          BigInt(sigData.dueDate),
          rwaType,
          cat,
          BigInt(sigData.salt),
          sigData.clientSig as `0x${string}`,
        ],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Minted EIP-712 verified wcRWA NFT ($${rwaFaceValue}) on Base Sepolia!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "RWA mint failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleInvestorFundRwa = async (inv: OnchainInvoice) => {
    setBusy("Pool investor funding RWA on Base Sepolia (85% advance + 15% reserve)...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "investorFundInvoice",
          invoiceId: inv.id,
          advanceUnits: inv.advanceUnits.toString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `RWA #${inv.id} funded! 85% USDC sent to worker, 15% locked in first-loss reserve.`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Funding failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClientRepayRwa = async (inv: OnchainInvoice) => {
    setBusy("Client repaying RWA face value & releasing 15% reserve to worker...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/demo-actor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clientRepayInvoice",
          invoiceId: inv.id,
          faceValueUnits: inv.faceValueUnits.toString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `RWA #${inv.id} repaid onchain! Investor paid & 15% reserve released back to worker.`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Repay failed",
      });
    } finally {
      setBusy(null);
    }
  };

  // Tab 5 actions (AI Ops Agent Vault)
  const handleSetupAndDepositVault = async () => {
    if (!userAddress) return;
    setBusy("Configuring your isolated AI Vault, allowlisting vendors & depositing USDC...");
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();

      if (!vaultState?.configured || vaultState.agent === "0x0000000000000000000000000000000000000000") {
        const cfgHash = await wc.writeContract({
          address: addresses.AgentGuardrailVault as Address,
          abi: AGENT_VAULT_ABI,
          functionName: "configureVault",
          args: [
            addresses.deployer as Address,
            parseUnits("500", 6),
            parseUnits("1000", 6),
            parseUnits("100", 6),
          ],
        });
        await publicClient.waitForTransactionReceipt({ hash: cfgHash });
      }

      for (const vName of ["Figma Pro", "OpenAI API", "Cloudflare Hosting"]) {
        if (!allowlistMap[vName]) {
          const alHash = await wc.writeContract({
            address: addresses.AgentGuardrailVault as Address,
            abi: AGENT_VAULT_ABI,
            functionName: "setVendorAllowlist",
            args: [vendorNameToAddress(vName), true],
          });
          await publicClient.waitForTransactionReceipt({ hash: alHash });
        }
      }

      const units = safeClientUsdcUnits(depositAmount);
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.AgentGuardrailVault as Address],
      });
      if (curAllow < units) {
        const appHash = await wc.writeContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "approve",
          args: [addresses.AgentGuardrailVault as Address, maxUint256],
        });
        await publicClient.waitForTransactionReceipt({ hash: appHash });
      }

      const depHash = await wc.writeContract({
        address: addresses.AgentGuardrailVault as Address,
        abi: AGENT_VAULT_ABI,
        functionName: "deposit",
        args: [units],
      });
      await publicClient.waitForTransactionReceipt({ hash: depHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `AI Vault configured & funded with $${depositAmount} USDC on Base Sepolia!`,
        txHash: depHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Vault setup failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleToggleVendor = async (vName: string, allow: boolean) => {
    setBusy(`${allow ? "Allowlisting" : "Revoking"} ${vName} onchain...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.AgentGuardrailVault as Address,
        abi: AGENT_VAULT_ABI,
        functionName: "setVendorAllowlist",
        args: [vendorNameToAddress(vName), allow],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `${vName} ${allow ? "allowlisted" : "revoked"} in AgentGuardrailVault!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Allowlist update failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleTriggerAiAgent = async (useNaturalPrompt: boolean) => {
    if (!userAddress) return;
    if (
      !vaultState?.configured ||
      vaultState.agent === "0x0000000000000000000000000000000000000000"
    ) {
      setStatusBanner({
        type: "info",
        text: "Click 'Initialize Vault & Deposit' above first to activate your AI Agent vault on Base Sepolia!",
      });
      return;
    }
    setBusy("AI Assistant evaluating & submitting payment...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useNaturalPrompt
            ? { vaultOwner: userAddress, prompt: agentPrompt }
            : {
                vaultOwner: userAddress,
                vendor: agentVendor,
                amountUsdc: agentAmount,
                purpose: agentPurpose,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await refreshChainData();
      const gate = Number(vaultState?.thresholdUsdc || 100);
      setStatusBanner({
        type: "ok",
        text: `${data.reasoning} (${data.amountUsdc > gate ? "Queued for human approval" : "Executed immediately"})`,
        txHash: data.txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Agent call blocked by onchain guardrails",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleResolvePending = async (reqId: number, approve: boolean) => {
    setBusy(`${approve ? "Approving" : "Rejecting"} pending agent request #${reqId}...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.AgentGuardrailVault as Address,
        abi: AGENT_VAULT_ABI,
        functionName: approve ? "approvePendingPayment" : "rejectPendingPayment",
        args: [BigInt(reqId)],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Request #${reqId} ${approve ? "approved & paid" : "rejected"} on Base Sepolia!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Resolution failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleWithdrawVault = async () => {
    if (!userAddress) return;
    setBusy(`Withdrawing $${withdrawAmount} USDC from vault...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const units = safeClientUsdcUnits(withdrawAmount);
      const txHash = await wc.writeContract({
        address: addresses.AgentGuardrailVault as Address,
        abi: AGENT_VAULT_ABI,
        functionName: "withdraw",
        args: [units, userAddress],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Withdrew $${withdrawAmount} USDC back to your wallet!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Withdraw failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCancelFundedMilestone = async (milestoneId: number) => {
    setBusy(`Cancelling Milestone #${milestoneId} & refunding client...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.WorkPayRouter as Address,
        abi: WORK_PAY_ROUTER_ABI,
        functionName: "cancelFundedMilestone",
        args: [BigInt(milestoneId)],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Milestone #${milestoneId} cancelled & USDC refunded to client.`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Cancel failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCancelInvoiceRwa = async (invoiceId: number) => {
    setBusy(`Cancelling listed RWA #${invoiceId}...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.InvoiceRWAPool as Address,
        abi: INVOICE_RWA_POOL_ABI,
        functionName: "cancelInvoice",
        args: [BigInt(invoiceId)],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Listed RWA #${invoiceId} cancelled and burned.`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Cancel RWA failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleLookupTalent = async (addrOverride?: string) => {
    const target = (addrOverride || lookupAddr || userAddress || "").trim();
    if (!isAddress(target)) {
      setStatusBanner({ type: "err", text: "Enter a valid worker 0x address to verify." });
      return;
    }
    setBusy("Checking onchain verified skill badges...");
    setStatusBanner(null);
    try {
      const entries = await Promise.all(
        PROFESSIONS.map(async (p) => {
          const t = await publicClient.readContract({
            address: addresses.ZKCredentialVerifier as Address,
            abi: ZK_VERIFIER_ABI,
            functionName: "verifiedTier",
            args: [target as Address, p.category],
          });
          return [p.category, Number(t)] as const;
        })
      );
      setLookupTiers(Object.fromEntries(entries));
      setLookupCheckedAddr(target);
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Lookup failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleInvestorFundFromOwnWallet = async (inv: OnchainInvoice) => {
    if (!userAddress) return;
    setBusy(`Funding Advance #${inv.id} from your wallet...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.InvoiceRWAPool as Address],
      });
      if (curAllow < inv.advanceUnits) {
        const appHash = await wc.writeContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "approve",
          args: [addresses.InvoiceRWAPool as Address, maxUint256],
        });
        await publicClient.waitForTransactionReceipt({ hash: appHash });
      }
      const txHash = await wc.writeContract({
        address: addresses.InvoiceRWAPool as Address,
        abi: INVOICE_RWA_POOL_ABI,
        functionName: "fundInvoice",
        args: [BigInt(inv.id)],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Advance #${inv.id} funded! You now hold the wcRWA #${inv.id} yield note.`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Funding failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClientRepayFromOwnWallet = async (inv: OnchainInvoice) => {
    if (!userAddress) return;
    setBusy(`Repaying Advance #${inv.id} from your wallet...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.InvoiceRWAPool as Address],
      });
      if (curAllow < inv.faceValueUnits) {
        const appHash = await wc.writeContract({
          address: addresses.MockUSDC as Address,
          abi: MOCK_USDC_ABI,
          functionName: "approve",
          args: [addresses.InvoiceRWAPool as Address, maxUint256],
        });
        await publicClient.waitForTransactionReceipt({ hash: appHash });
      }
      const txHash = await wc.writeContract({
        address: addresses.InvoiceRWAPool as Address,
        abi: INVOICE_RWA_POOL_ABI,
        functionName: "repayInvoice",
        args: [BigInt(inv.id)],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: `Repaid $${Number(formatUnits(inv.faceValueUnits, 6)).toFixed(2)} USDC onchain!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Repay failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSendChatMessage = async (milestoneId: number) => {
    if (!userAddress || (!chatInput.trim() && !chatFile) || chatBusy) return;
    setChatBusy(true);
    try {
      let mediaUrl: string | undefined;
      let mediaName: string | undefined;
      let mediaType: string | undefined;

      if (chatFile) {
        const fd = new FormData();
        fd.append("file", chatFile);
        const upRes = await authFetch("/api/ipfs", { method: "POST", body: fd });
        const upData = await upRes.json();
        if (!upRes.ok) throw new Error(upData.error || "Media upload failed");
        mediaUrl = upData.gatewayUrl;
        mediaName = chatFile.name;
        mediaType = chatFile.type;
      }

      const res = await authFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId,
          senderAddress: userAddress,
          text: chatInput.trim(),
          mediaUrl,
          mediaName,
          mediaType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setChats((prev) => ({ ...prev, [String(milestoneId)]: data.messages || [] }));
      const summary = chatInput.trim() || `Shared attachment: ${mediaName || "file"}`;
      const targetMs = milestones.find((m) => m.id === milestoneId);
      if (targetMs) {
        if (roleMode === "admin") {
          notifyUser(
            targetMs.client,
            `Moderator Message on #${milestoneId}: ${targetMs.title}`,
            `Moderator wrote on "${targetMs.title}": "${summary}"`
          );
          notifyUser(
            targetMs.worker,
            `Moderator Message on #${milestoneId}: ${targetMs.title}`,
            `Moderator wrote on "${targetMs.title}": "${summary}"`
          );
        } else {
          const recipient =
            userAddress.toLowerCase() === targetMs.client.toLowerCase()
              ? targetMs.worker
              : targetMs.client;
          notifyUser(
            recipient,
            `New Message on #${milestoneId}: ${targetMs.title}`,
            `New message on "${targetMs.title}": "${summary}"`
          );
        }
      }
      setChatInput("");
      setChatFile(null);
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Could not send message",
      });
    } finally {
      setChatBusy(false);
    }
  };

  const handleCreateJob = async () => {
    if (!userAddress) return;
    const cat = PROFESSIONS[newJobCatIdx];
    setBusy("Posting open job...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          clientAddress: userAddress,
          title: newJobTitle,
          category: cat.category,
          categoryLabel: cat.label,
          budgetUsdc: newJobBudget,
          minTier: newJobMinTier,
          description: newJobDesc,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs(data.jobs);
      setStatusBanner({ type: "ok", text: `Posted job: "${newJobTitle}" ($${newJobBudget} USDC)` });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Could not post job",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleApplyToJob = async (jobId: string) => {
    if (!userAddress) return;
    setBusy("Submitting application with your verified badge...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          jobId,
          workerAddress: userAddress,
          note: applyNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs(data.jobs);
      const appliedJob = jobs.find((j) => j.id === jobId);
      if (appliedJob) {
        notifyUser(
          appliedJob.clientAddress,
          `New Applicant for "${appliedJob.title}"`,
          `A verified worker (${shortAddr(userAddress)}) applied to your $${appliedJob.budgetUsdc} USDC job "${appliedJob.title}". Note: "${applyNote}"`
        );
      }
      setStatusBanner({ type: "ok", text: "Application submitted! Client can now hire & lock escrow." });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Application failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleWithdrawApplication = async (jobId: string) => {
    if (!userAddress) return;
    setBusy("Withdrawing application...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "withdrawApplication",
          jobId,
          workerAddress: userAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs(data.jobs);
      setStatusBanner({ type: "ok", text: "Application withdrawn." });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Could not withdraw application",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    if (!userAddress) return;
    setBusy("Deleting job listing...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deleteJob",
          jobId,
          clientAddress: userAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs(data.jobs);
      setStatusBanner({ type: "ok", text: "Job listing deleted." });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Could not delete job",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRemoveApplicant = async (jobId: string, workerAddr: string) => {
    if (!userAddress) return;
    setBusy("Removing applicant...");
    setStatusBanner(null);
    try {
      const res = await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "removeApplicant",
          jobId,
          clientAddress: userAddress,
          workerAddress: workerAddr,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs(data.jobs);
      setStatusBanner({ type: "ok", text: "Applicant removed." });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Could not remove applicant",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleHireApplicant = async (
    job: { id: string; title: string; budgetUsdc: number },
    workerAddr: string
  ) => {
    if (!userAddress) return;
    setBusy(`Locking $${job.budgetUsdc} USDC escrow for ${shortAddr(workerAddr)}...`);
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const units = safeClientUsdcUnits(job.budgetUsdc);
      const curAllow = await publicClient.readContract({
        address: addresses.MockUSDC as Address,
        abi: MOCK_USDC_ABI,
        functionName: "allowance",
        args: [userAddress, addresses.WorkPayRouter as Address],
      });
      if (curAllow < units) {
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
        functionName: "createMilestone",
        args: [workerAddr as Address, units, job.title],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });

      await authFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "markHired", jobId: job.id, clientAddress: userAddress }),
      });
      await refreshChainData();
      notifyUser(
        workerAddr,
        `You Were Hired: "${job.title}" ($${job.budgetUsdc} USDC)`,
        `A client hired you for "${job.title}" and locked $${job.budgetUsdc} USDC in escrow on Base Sepolia. Open Work & Tips to start!`
      );
      setStatusBanner({
        type: "ok",
        text: `Hired ${shortAddr(workerAddr)} & locked $${job.budgetUsdc} USDC in escrow!`,
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Hire failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const handlePauseAgent = async () => {
    setBusy("Triggering emergency AI agent kill-switch onchain...");
    setStatusBanner(null);
    try {
      const wc = await getWalletClient();
      const txHash = await wc.writeContract({
        address: addresses.AgentGuardrailVault as Address,
        abi: AGENT_VAULT_ABI,
        functionName: "pauseAgent",
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      await refreshChainData();
      setStatusBanner({
        type: "ok",
        text: "AI Agent paused onchain (agent address revoked).",
        txHash,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Pause failed",
      });
    } finally {
      setBusy(null);
    }
  };

  const tabs: { key: TabKey; label: string; desc: string; icon: React.ReactNode }[] = [
    { key: "onboard", label: "Wallet & Overview", desc: "Balance, one-time drop & account", icon: <Wallet className="w-4 h-4" /> },
    { key: "zk", label: "Skill Verification", desc: "AI assessment & private ZK badge", icon: <ShieldCheck className="w-4 h-4" /> },
    { key: "escrow", label: "Work & Tips", desc: "Milestone escrow, deliverables & fan tips", icon: <Gavel className="w-4 h-4" /> },
    { key: "rwa", label: "Early Cash-Out", desc: "Invoice & royalty RWA advances", icon: <FileText className="w-4 h-4" /> },
    { key: "agent", label: "AI Assistant", desc: "Automated bills & approval queue", icon: <Bot className="w-4 h-4" /> },
  ];

  const clientTabs: {
    key: "talent" | "hire" | "invest" | "support";
    label: string;
    desc: string;
    icon: React.ReactNode;
  }[] = [
    { key: "talent", label: "Verify Talent", desc: "Check private skill badges before hiring", icon: <ShieldCheck className="w-4 h-4" /> },
    { key: "hire", label: "Hire & Escrow", desc: "Lock upfront milestone pay & review work", icon: <Gavel className="w-4 h-4" /> },
    { key: "invest", label: "Fund Advances", desc: "Back verified invoices & royalties for yield", icon: <FileText className="w-4 h-4" /> },
    { key: "support", label: "Tip Creators", desc: "Send direct tips & subscriptions", icon: <Heart className="w-4 h-4" /> },
  ];

  const activeCategory = PROFESSIONS[selectedProfIdx].category;
  const activeOnchainTier = verifiedTiers[activeCategory] || 0;
  const activeTabMeta =
    roleMode === "admin"
      ? {
          label: "Moderator Console",
          desc: "Arbitrate disputes, chat with parties & manage users",
        }
      : roleMode === "worker"
      ? tabs.find((t) => t.key === activeTab) || tabs[0]
      : clientTabs.find((t) => t.key === clientTab) || clientTabs[0];

  // Clean, focused Sign-In Gate when signed out
  if (!ready || !authenticated || !userAddress) {
    return (
      <div className="min-h-screen bg-[#eef2f7] flex flex-col justify-between p-6">
        <div className="max-w-5xl mx-auto w-full flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 hover:opacity-80 transition">
            <WorkChainLogo />
            <span className="font-extrabold text-lg tracking-tight text-slate-900">
              WorkChain
            </span>
          </Link>
          <Link href="/" className="text-xs font-semibold text-slate-600 hover:text-slate-900">
            ← Back to home
          </Link>
        </div>

        <div className="max-w-md w-full mx-auto bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center mx-auto">
            <WorkChainLogo />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Sign in to WorkChain
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Use your email or Google account to open your workspace: verify skills, manage
              milestone escrow, cash out retainers early, and automate work bills.
            </p>
          </div>

          <button
            onClick={login}
            disabled={!ready}
            className="w-full py-3 px-5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition inline-flex items-center justify-center gap-2 shadow-xs"
          >
            {ready ? "Continue with Email or Google" : "Loading..."}
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-4 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> No seed phrase
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Gas covered
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Base Sepolia
            </span>
          </div>
        </div>

        <div className="text-center text-xs text-slate-400">
          WorkChain · Global Talent, Creator &amp; Financial OS
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#eef2f7] flex flex-col lg:flex-row">
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 p-5 justify-between shrink-0 sticky top-0 h-screen">
        <div className="space-y-6">
          <Link href="/" className="flex items-center gap-3 hover:opacity-85 transition">
            <WorkChainLogo />
            <div>
              <div className="font-extrabold text-base tracking-tight text-slate-900">
                WorkChain
              </div>
              <div className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Base Sepolia
              </div>
            </div>
          </Link>

          {/* Role Switcher */}
          <div
            className={`grid ${
              isAdmin ? "grid-cols-3" : "grid-cols-2"
            } p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold`}
          >
            <button
              type="button"
              onClick={() => setRoleMode("worker")}
              className={`py-1.5 rounded-lg transition ${
                roleMode === "worker"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Worker
            </button>
            <button
              type="button"
              onClick={() => setRoleMode("client")}
              className={`py-1.5 rounded-lg transition ${
                roleMode === "client"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Client
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setRoleMode("admin")}
                className={`py-1.5 rounded-lg transition ${
                  roleMode === "admin"
                    ? "bg-white text-rose-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Admin
              </button>
            )}
          </div>

          <nav className="space-y-1">
            {roleMode === "admin" ? (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center gap-2">
                <Gavel className="w-4 h-4 text-rose-700" />
                <span>Moderator Console</span>
              </div>
            ) : roleMode === "worker"
              ? tabs.map((t) => {
                  const active = activeTab === t.key;
                  return (
                    <button
                      key={t.key}
                      onClick={() => setActiveTab(t.key)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left ${
                        active
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  );
                })
              : clientTabs.map((t) => {
                  const active = clientTab === t.key;
                  return (
                    <button
                      key={t.key}
                      onClick={() => setClientTab(t.key)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left ${
                        active
                          ? "bg-blue-700 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  );
                })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] text-slate-500 truncate">
              {user?.email?.address || user?.google?.email || "Signed In"}
            </div>
            <div className="flex items-center justify-between gap-2">
              <CopyAddress
                address={userAddress}
                className="text-xs font-bold text-slate-900"
              />
              <a
                href={`${BASESCAN_ADDR_URL}${userAddress}`}
                target="_blank"
                rel="noreferrer"
                title="View on BaseScan"
                className="text-blue-700 hover:text-blue-900 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
          <button
            onClick={logout}
            className="w-full py-2 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Header + Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link href="/" className="lg:hidden">
                <WorkChainLogo />
              </Link>
              <div>
                <h1 className="text-base font-bold text-slate-900">{activeTabMeta.label}</h1>
                <p className="text-xs text-slate-500 hidden sm:block">{activeTabMeta.desc}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => setRampModal("onramp")}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 font-semibold hover:bg-slate-200"
              >
                <CreditCard className="w-3.5 h-3.5" /> Buy USDC
                <span className="text-[10px] px-1.5 rounded bg-slate-200 text-slate-600">
                  Soon
                </span>
              </button>
              <button
                onClick={() => setRampModal("offramp")}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 font-semibold hover:bg-slate-200"
              >
                <Building2 className="w-3.5 h-3.5" /> Withdraw
                <span className="text-[10px] px-1.5 rounded bg-slate-200 text-slate-600">
                  Soon
                </span>
              </button>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200">
                <Coins className="w-3.5 h-3.5 text-blue-700" />
                <span className="font-bold text-slate-900">${usdcBalance} USDC</span>
              </div>
              <button
                onClick={refreshChainData}
                title="Refresh onchain state"
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={logout}
                title="Sign out"
                className="lg:hidden p-2 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile Navigation */}
          <div className="lg:hidden px-4 flex items-center gap-2 overflow-x-auto py-2 border-t border-slate-100">
            <button
              onClick={() => setRoleMode(roleMode === "worker" ? "client" : "worker")}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap"
            >
              {roleMode === "worker" ? "Switch to Client" : "Switch to Worker"}
            </button>
            {roleMode === "worker"
              ? tabs.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setActiveTab(t.key)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      activeTab === t.key
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))
              : clientTabs.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setClientTab(t.key)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      clientTab === t.key
                        ? "bg-blue-700 text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
          </div>
        </header>

        {/* Floating Top-Right Notification Toast */}
        {(busy || statusBanner) && (
          <div className="fixed top-4 right-4 z-50 w-full max-w-md px-4 sm:px-0 space-y-2 pointer-events-none">
            {busy && (
              <div className="pointer-events-auto p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex items-center gap-2 shadow-lg">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                <span>{busy}</span>
              </div>
            )}
            {statusBanner && (
              <div
                className={`pointer-events-auto p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 shadow-lg ${
                  statusBanner.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : statusBanner.type === "err"
                    ? "bg-rose-50 border-rose-200 text-rose-900"
                    : "bg-slate-100 border-slate-300 text-slate-800"
                }`}
              >
                <div className="space-y-1">
                  <div className="font-medium">{statusBanner.text}</div>
                  {statusBanner.txHash && (
                    <a
                      href={`${BASESCAN_TX_URL}${statusBanner.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono font-bold underline inline-flex items-center gap-1"
                    >
                      View on BaseScan ({shortAddr(statusBanner.txHash)})
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                <button
                  onClick={() => setStatusBanner(null)}
                  className="shrink-0 text-slate-500 hover:text-slate-800 font-bold px-1"
                  aria-label="Close notification"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Content */}
        <main className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-5 flex-1 space-y-6">
          {myModStatus !== "Active" && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-medium ${
                myModStatus === "Banned"
                  ? "bg-rose-50 border-rose-300 text-rose-900"
                  : "bg-amber-50 border-amber-300 text-amber-900"
              }`}
            >
              <strong>
                Account {myModStatus}:
              </strong>{" "}
              {myModStatus === "Banned"
                ? "Your account has been suspended by a moderator and cannot post jobs, apply, chat, or verify skills."
                : "Your account has been flagged for moderator review."}
              {myModReason ? ` Reason: ${myModReason}` : ""}
            </div>
          )}

          {/* ==================== ADMIN / MODERATOR MODE ==================== */}
          {roleMode === "admin" && isAdmin && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200">
                      Moderator Arbitration
                    </span>
                    <h2 className="text-lg font-bold text-slate-900 mt-1">
                      Disputed Milestones ({milestones.filter((m) => m.status === "Disputed").length})
                    </h2>
                  </div>
                </div>

                {milestones.filter((m) => m.status === "Disputed").length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                    No active disputes right now.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {milestones
                      .filter((m) => m.status === "Disputed")
                      .map((m) => (
                        <div
                          key={m.id}
                          className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2 text-xs"
                        >
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-slate-900">
                              #{m.id} · {m.title}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                              Disputed · ${m.amountUsdc} USDC
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 flex flex-wrap items-center gap-1">
                            <span>Client:</span>
                            <CopyAddress address={m.client} />
                            <span>→ Worker:</span>
                            <CopyAddress address={m.worker} />
                          </div>
                          {m.deliverableUri && (() => {
                            const href = m.deliverableUri.startsWith("ipfs://")
                              ? `https://gateway.pinata.cloud/ipfs/${m.deliverableUri.slice(7)}`
                              : /^https?:\/\//i.test(m.deliverableUri)
                              ? m.deliverableUri
                              : null;
                            return href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block text-[11px] font-mono text-blue-700 underline truncate"
                              >
                                Deliverable: {m.deliverableUri}
                              </a>
                            ) : (
                              <div className="text-[11px] font-mono text-blue-700 truncate">
                                Deliverable: {m.deliverableUri}
                              </div>
                            );
                          })()}
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              onClick={() => handleAdminResolveDispute(m.id, true)}
                              disabled={!!busy}
                              className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                            >
                              Release to Worker
                            </button>
                            <button
                              onClick={() => handleAdminResolveDispute(m.id, false)}
                              disabled={!!busy}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
                            >
                              Refund Client
                            </button>
                          </div>

                          {/* 3-Way Admin <-> Client <-> Worker Chatbox */}
                          <div className="pt-2 border-t border-rose-200/70">
                            <button
                              onClick={() => setOpenChatId(openChatId === m.id ? null : m.id)}
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              {openChatId === m.id
                                ? "Hide Dispute Chat"
                                : `Chat with Client & Worker (${(chats[String(m.id)] || []).length})`}
                            </button>
                            {openChatId === m.id && (
                              <div className="mt-2 p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                <div className="max-h-40 overflow-y-auto space-y-1.5">
                                  {(chats[String(m.id)] || []).length === 0 ? (
                                    <div className="text-[11px] text-slate-400">
                                      No messages yet. Message both Client and Worker here.
                                    </div>
                                  ) : (
                                    (chats[String(m.id)] || []).map((msg) => {
                                      const isModeratorMsg = msg.role === "Admin";
                                      return (
                                        <div
                                          key={msg.id}
                                          className={`p-2 rounded-lg text-[11px] ${
                                            isModeratorMsg
                                              ? "bg-rose-50 text-rose-950 border border-rose-200 ml-4"
                                              : "bg-slate-100 text-slate-900 mr-4"
                                          }`}
                                        >
                                          <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                                            <span className="font-semibold">
                                              {isModeratorMsg
                                                ? "Admin (You)"
                                                : `${msg.role} (${shortAddr(msg.senderAddress)})`}
                                            </span>
                                            <span>{msg.sentAt}</span>
                                          </div>
                                          {msg.text && <div>{msg.text}</div>}
                                          {msg.mediaUrl && (
                                            <a
                                              href={msg.mediaUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="mt-1.5 block"
                                            >
                                              {msg.mediaType?.startsWith("image/") ||
                                              /\.(png|jpe?g|gif|webp)$/i.test(msg.mediaName || "") ? (
                                                <img
                                                  src={msg.mediaUrl}
                                                  alt={msg.mediaName || "attachment"}
                                                  className="max-h-36 rounded-lg border border-slate-200 object-cover"
                                                />
                                              ) : (
                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 underline text-[11px]">
                                                  <Paperclip className="w-3 h-3" />
                                                  {msg.mediaName || "View Attachment"}
                                                </span>
                                              )}
                                            </a>
                                          )}
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                                {chatFile && (
                                  <div className="flex items-center justify-between px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-[11px] text-blue-900">
                                    <span className="truncate">Attached: {chatFile.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => setChatFile(null)}
                                      className="ml-2 font-bold text-rose-600"
                                    >
                                      ×
                                    </button>
                                  </div>
                                )}
                                <div className="flex gap-1.5 items-center">
                                  <label className="p-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-slate-600" title="Attach image or file">
                                    <Paperclip className="w-3.5 h-3.5" />
                                    <input
                                      type="file"
                                      className="hidden"
                                      onChange={(e) => setChatFile(e.target.files?.[0] || null)}
                                    />
                                  </label>
                                  <input
                                    value={chatInput}
                                    onChange={(e) => setChatInput(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") handleSendChatMessage(m.id);
                                    }}
                                    placeholder="Message Client & Worker as Moderator..."
                                    className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-[11px]"
                                  />
                                  <button
                                    onClick={() => handleSendChatMessage(m.id)}
                                    disabled={chatBusy || (!chatInput.trim() && !chatFile)}
                                    className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold text-[11px] disabled:opacity-50"
                                  >
                                    {chatBusy ? "..." : "Send"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Admin User Moderation & Tier Score Management */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                <div>
                  <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-300">
                    User Controls
                  </span>
                  <h3 className="text-base font-bold text-slate-900 mt-1">
                    Assign Tier Score &amp; Flag / Ban / Unban Users
                  </h3>
                </div>

                <div className="grid md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="font-bold text-slate-900">1. User Moderation</div>
                    <input
                      value={modTargetAddr}
                      onChange={(e) => setModTargetAddr(e.target.value)}
                      placeholder="User 0x wallet address..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                    <input
                      value={modReason}
                      onChange={(e) => setModReason(e.target.value)}
                      placeholder="Reason (optional)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() =>
                          handleAdminSetModeration(modTargetAddr, "Flagged", modReason)
                        }
                        disabled={!!busy}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50"
                      >
                        Flag User
                      </button>
                      <button
                        onClick={() =>
                          handleAdminSetModeration(modTargetAddr, "Banned", modReason)
                        }
                        disabled={!!busy}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
                      >
                        Ban User
                      </button>
                      <button
                        onClick={() =>
                          handleAdminSetModeration(modTargetAddr, "Active", "")
                        }
                        disabled={!!busy}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Unban / Restore
                      </button>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="font-bold text-slate-900">2. Assign Verified Tier Score</div>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={modCategory}
                        onChange={(e) => setModCategory(Number(e.target.value))}
                        className="col-span-2 px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      >
                        {PROFESSIONS.map((p) => (
                          <option key={p.category} value={p.category}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={modTier}
                        onChange={(e) => setModTier(Number(e.target.value))}
                        className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value={1}>Bronze (1)</option>
                        <option value={2}>Silver (2)</option>
                        <option value={3}>Gold (3)</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={modScore}
                        onChange={(e) => setModScore(Number(e.target.value))}
                        className="w-24 px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                      <span className="text-slate-500">/ 100 score</span>
                      <button
                        onClick={handleAdminSetTierScore}
                        disabled={!!busy}
                        className="ml-auto px-3.5 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                      >
                        Save Tier Score
                      </button>
                    </div>
                  </div>
                </div>

                {Object.keys(moderationMap).length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Moderated / Tier-Assigned Users
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                      {Object.entries(moderationMap).map(([addr, rec]) => (
                        <div
                          key={addr}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-mono font-bold text-slate-900">{addr}</span>
                            <span
                              className={`ml-2 px-2 py-0.5 rounded text-[10px] font-bold ${
                                rec.status === "Banned"
                                  ? "bg-rose-100 text-rose-800"
                                  : rec.status === "Flagged"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {rec.status}
                            </span>
                            {rec.reason && (
                              <span className="ml-2 text-slate-500">{rec.reason}</span>
                            )}
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => setModTargetAddr(addr)}
                              className="px-2 py-1 rounded bg-white border border-slate-300 text-slate-700 font-semibold"
                            >
                              Select
                            </button>
                            {rec.status !== "Active" && (
                              <button
                                onClick={() => handleAdminSetModeration(addr, "Active", "")}
                                disabled={!!busy}
                                className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold"
                              >
                                Unban
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                <h3 className="text-base font-bold text-slate-900">
                  All Platform Milestones ({milestones.length})
                </h3>
                <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                  {milestones.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          #{m.id} · {m.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center gap-1">
                          <CopyAddress address={m.client} />
                          <span>→</span>
                          <CopyAddress address={m.worker} />
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-semibold">
                        {m.status} · ${m.amountUsdc}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== CLIENT / INVESTOR MODE ==================== */}
          {roleMode === "client" && (
            <>
              {/* CLIENT TAB 1: VERIFY TALENT */}
              {clientTab === "talent" && (
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200">
                      Private Credential Verifier
                    </span>
                    <h2 className="text-xl font-bold text-slate-900">
                      Verify a Worker&apos;s Skills Before Hiring
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Enter any worker or creator&apos;s wallet address to check their verified
                      skill tier onchain, without accessing their private documents or personal
                      info.
                    </p>
                    <div className="space-y-2.5 text-xs">
                      <input
                        value={lookupAddr}
                        onChange={(e) => setLookupAddr(e.target.value)}
                        placeholder={`Worker 0x address (default: ${shortAddr(userAddress)})`}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 font-mono"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => handleLookupTalent()}
                          disabled={!!busy}
                          className="px-4 py-2.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                        >
                          Verify Badges
                        </button>
                        <button
                          onClick={() => {
                            setLookupAddr(userAddress);
                            handleLookupTalent(userAddress);
                          }}
                          disabled={!!busy}
                          className="px-3.5 py-2.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-semibold hover:bg-slate-200"
                        >
                          Check My Own Badges
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                    <h2 className="text-lg font-bold text-slate-900">Verified Skill Tiers</h2>
                    {lookupTiers ? (
                      <div className="space-y-2 text-xs">
                        <div className="text-slate-500 font-mono">
                          Worker: {lookupCheckedAddr}
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {PROFESSIONS.map((p) => {
                            const t = lookupTiers[p.category] || 0;
                            return (
                              <div
                                key={p.category}
                                className={`p-3 rounded-lg border ${
                                  t > 0
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                                    : "bg-slate-50 border-slate-200 text-slate-500"
                                }`}
                              >
                                <div className="font-bold">{p.label}</div>
                                <div className="mt-0.5">{tierName(t)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                        Enter a worker address on the left to inspect their verified badges.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* CLIENT TAB 2: HIRE, POST JOBS & ESCROW */}
              {clientTab === "hire" && (
                <div className="space-y-6">
                  <div className="grid md:grid-cols-2 gap-6">
                    {/* Post a Job */}
                    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3.5">
                      <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200">
                        Post Open Job
                      </span>
                      <h2 className="text-xl font-bold text-slate-900">
                        Find Verified Talent
                      </h2>
                      <div className="space-y-2.5 text-xs">
                        <input
                          value={newJobTitle}
                          onChange={(e) => setNewJobTitle(e.target.value)}
                          placeholder="Job title (e.g. Brand Designer)"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <select
                            value={newJobCatIdx}
                            onChange={(e) => setNewJobCatIdx(Number(e.target.value))}
                            className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                          >
                            {PROFESSIONS.map((p, idx) => (
                              <option key={p.category} value={idx}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            value={newJobBudget}
                            onChange={(e) => setNewJobBudget(Number(e.target.value))}
                            placeholder="Budget"
                            className="px-3 py-2 rounded-lg border border-slate-300"
                          />
                          <select
                            value={newJobMinTier}
                            onChange={(e) => setNewJobMinTier(Number(e.target.value))}
                            className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                          >
                            <option value={0}>Any Tier</option>
                            <option value={1}>Min Bronze</option>
                            <option value={2}>Min Silver</option>
                            <option value={3}>Min Gold</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          value={newJobDesc}
                          onChange={(e) => setNewJobDesc(e.target.value)}
                          placeholder="Short description..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300"
                        />
                        <button
                          onClick={handleCreateJob}
                          disabled={!!busy}
                          className="w-full py-2.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                        >
                          Post Open Job (${newJobBudget} USDC)
                        </button>
                        <p className="text-[11px] text-slate-500">
                          Posting is free. Your USDC is only deducted when you hire an applicant and lock escrow.
                        </p>
                      </div>
                    </div>

                    {/* Direct Hire & Lock Escrow */}
                    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3.5">
                      <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Direct Hire
                      </span>
                      <h2 className="text-xl font-bold text-slate-900">
                        Hire Directly by Address
                      </h2>
                      <p className="text-xs text-slate-600">
                        Already know your worker? Lock milestone pay in escrow right away.
                      </p>
                      <div className="space-y-2.5 text-xs">
                        <input
                          value={customWorker}
                          onChange={(e) => setCustomWorker(e.target.value)}
                          placeholder="Worker 0x address..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            value={msTitle}
                            onChange={(e) => setMsTitle(e.target.value)}
                            placeholder="Job / milestone title"
                            className="col-span-2 px-3 py-2 rounded-lg border border-slate-300"
                          />
                          <input
                            type="number"
                            value={msAmount}
                            onChange={(e) => setMsAmount(Number(e.target.value))}
                            className="px-3 py-2 rounded-lg border border-slate-300"
                          />
                        </div>
                        <button
                          onClick={handleLockEscrowAsClient}
                          disabled={!!busy}
                          className="w-full py-2.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                        >
                          Lock ${msAmount} USDC in Escrow
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Posted Jobs & Applicants + My Funded Contracts */}
                  <div className="grid md:grid-cols-2 gap-6">
                    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                      <h2 className="text-lg font-bold text-slate-900">
                        Your Open Jobs &amp; Applicants
                      </h2>
                      <div className="space-y-3 max-h-80 overflow-y-auto">
                        {jobs.filter(
                          (j) => j.clientAddress.toLowerCase() === userAddress.toLowerCase()
                        ).length === 0 ? (
                          <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                            Post a job above to start receiving verified applicants.
                          </div>
                        ) : (
                          jobs
                            .filter((j) => j.clientAddress.toLowerCase() === userAddress.toLowerCase())
                            .map((j) => (
                              <div
                                key={j.id}
                                className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs"
                              >
                                <div className="flex justify-between items-center gap-2">
                                  <span className="font-bold text-slate-900">{j.title}</span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                                      {j.status} · ${j.budgetUsdc}
                                    </span>
                                    <button
                                      onClick={() => handleDeleteJob(j.id)}
                                      disabled={!!busy}
                                      className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100 disabled:opacity-50"
                                      title="Delete job listing"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                                {j.applicants.length === 0 ? (
                                  <div className="text-slate-400">No applicants yet.</div>
                                ) : (
                                  <div className="space-y-1.5 pt-1">
                                    {j.applicants.map((a) => (
                                      <div
                                        key={a.address}
                                        className="p-2.5 rounded bg-white border border-slate-200 flex items-center justify-between gap-2"
                                      >
                                        <div>
                                          <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                                            <CopyAddress address={a.address} />
                                            <span>· {tierName(a.tier)}</span>
                                          </div>
                                          <div className="text-slate-500">{a.note}</div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          {j.status === "Open" && (
                                            <button
                                              onClick={() => handleHireApplicant(j, a.address)}
                                              disabled={!!busy}
                                              className="px-2.5 py-1.5 rounded bg-blue-700 text-white font-semibold"
                                            >
                                              Hire &amp; Lock
                                            </button>
                                          )}
                                          <button
                                            onClick={() => handleRemoveApplicant(j.id, a.address)}
                                            disabled={!!busy}
                                            className="px-2 py-1.5 rounded bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-700 font-semibold"
                                            title="Remove applicant"
                                          >
                                            Remove
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))
                        )}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                      <h2 className="text-lg font-bold text-slate-900">My Funded Contracts</h2>
                      <div className="space-y-2.5 max-h-80 overflow-y-auto">
                        {milestones.filter(
                          (m) => m.client.toLowerCase() === userAddress.toLowerCase()
                        ).length === 0 ? (
                          <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                            You haven&apos;t funded any milestones from this wallet yet.
                          </div>
                        ) : (
                          milestones
                            .filter((m) => m.client.toLowerCase() === userAddress.toLowerCase())
                            .map((m) => (
                              <div
                                key={m.id}
                                className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs"
                              >
                                <div className="flex justify-between items-center">
                                  <span className="font-bold text-slate-900">
                                    #{m.id} · {m.title}
                                  </span>
                                  <span className="px-2 py-0.5 rounded font-semibold bg-slate-200 text-slate-800">
                                    {m.status} · ${m.amountUsdc}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                                  <span>Worker:</span>
                                  <CopyAddress address={m.worker} />
                                </div>
                                {m.deliverableUri && (() => {
                                  const href = m.deliverableUri.startsWith("ipfs://")
                                    ? `https://gateway.pinata.cloud/ipfs/${m.deliverableUri.slice(7)}`
                                    : /^https?:\/\//i.test(m.deliverableUri)
                                    ? m.deliverableUri
                                    : null;
                                  return href ? (
                                    <a
                                      href={href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block text-[11px] text-blue-700 font-mono underline truncate"
                                    >
                                      Deliverable: {m.deliverableUri}
                                    </a>
                                  ) : (
                                    <div className="text-[11px] text-blue-700 font-mono truncate">
                                      Deliverable: {m.deliverableUri}
                                    </div>
                                  );
                                })()}
                                {(m.status === "Funded" ||
                                  m.status === "Submitted" ||
                                  m.status === "Disputed") && (
                                  <div className="flex flex-wrap gap-2 pt-1">
                                    <button
                                      onClick={() => handleClientApproveMilestone(m)}
                                      disabled={!!busy}
                                      className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                                    >
                                      Approve &amp; Release Pay
                                    </button>
                                    {m.status !== "Disputed" && (
                                      <button
                                        onClick={() => handleRaiseDispute(m.id, m.client)}
                                        disabled={!!busy}
                                        className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                                      >
                                        Raise Dispute
                                      </button>
                                    )}
                                  </div>
                                )}
                                <div className="pt-1.5 border-t border-slate-200/70">
                                  <button
                                    onClick={() =>
                                      setOpenChatId(openChatId === m.id ? null : m.id)
                                    }
                                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    {openChatId === m.id
                                      ? "Hide Chat"
                                      : `Chat with Worker (${(chats[String(m.id)] || []).length})`}
                                  </button>
                                  {openChatId === m.id && (
                                    <div className="mt-2 p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                      <div className="max-h-36 overflow-y-auto space-y-1.5">
                                        {(chats[String(m.id)] || []).length === 0 ? (
                                          <div className="text-[11px] text-slate-400">
                                            No messages yet. Say hello to your worker.
                                          </div>
                                        ) : (
                                          (chats[String(m.id)] || []).map((msg) => {
                                            const mine =
                                              msg.senderAddress.toLowerCase() ===
                                              userAddress.toLowerCase();
                                            return (
                                              <div
                                                key={msg.id}
                                                className={`p-2 rounded-lg text-[11px] ${
                                                  mine
                                                    ? "bg-blue-50 text-blue-950 ml-4"
                                                    : "bg-slate-100 text-slate-900 mr-4"
                                                }`}
                                              >
                                                <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                                                  <span className="font-semibold">
                                                    {mine ? "You" : msg.role}
                                                  </span>
                                                  <span>{msg.sentAt}</span>
                                                </div>
                                                {msg.text && <div>{msg.text}</div>}
                                                {msg.mediaUrl && (
                                                  <a
                                                    href={msg.mediaUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="mt-1.5 block"
                                                  >
                                                    {msg.mediaType?.startsWith("image/") ||
                                                    /\.(png|jpe?g|gif|webp)$/i.test(msg.mediaName || "") ? (
                                                      <img
                                                        src={msg.mediaUrl}
                                                        alt={msg.mediaName || "attachment"}
                                                        className="max-h-36 rounded-lg border border-slate-200 object-cover"
                                                      />
                                                    ) : (
                                                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 underline text-[11px]">
                                                        <Paperclip className="w-3 h-3" />
                                                        {msg.mediaName || "View Attachment"}
                                                      </span>
                                                    )}
                                                  </a>
                                                )}
                                              </div>
                                            );
                                          })
                                        )}
                                      </div>
                                      {chatFile && (
                                        <div className="flex items-center justify-between px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-[11px] text-blue-900">
                                          <span className="truncate">Attached: {chatFile.name}</span>
                                          <button
                                            type="button"
                                            onClick={() => setChatFile(null)}
                                            className="ml-2 font-bold text-rose-600"
                                          >
                                            ×
                                          </button>
                                        </div>
                                      )}
                                      <div className="flex gap-1.5 items-center">
                                        <label className="p-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-slate-600" title="Attach image or file">
                                          <Paperclip className="w-3.5 h-3.5" />
                                          <input
                                            type="file"
                                            className="hidden"
                                            onChange={(e) => setChatFile(e.target.files?.[0] || null)}
                                          />
                                        </label>
                                        <input
                                          value={chatInput}
                                          onChange={(e) => setChatInput(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") handleSendChatMessage(m.id);
                                          }}
                                          placeholder="Message worker..."
                                          className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-[11px]"
                                        />
                                        <button
                                          onClick={() => handleSendChatMessage(m.id)}
                                          disabled={chatBusy || (!chatInput.trim() && !chatFile)}
                                          className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold text-[11px] disabled:opacity-50"
                                        >
                                          {chatBusy ? "..." : "Send"}
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* CLIENT TAB 3: INVEST / FUND ADVANCES */}
              {clientTab === "invest" && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Investor Marketplace
                      </span>
                      <h2 className="text-xl font-bold text-slate-900 mt-1">
                        Fund Verified Invoices &amp; Royalties
                      </h2>
                    </div>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    {invoices.length === 0 ? (
                      <div className="md:col-span-2 p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                        No listed advances available yet.
                      </div>
                    ) : (
                      invoices.map((inv) => {
                        const fv = Number(formatUnits(inv.faceValueUnits, 6));
                        const adv = Number(formatUnits(inv.advanceUnits, 6));
                        const resv = Number(formatUnits(inv.reserveUnits, 6));
                        const isParticipant =
                          inv.worker.toLowerCase() === userAddress.toLowerCase() ||
                          inv.client.toLowerCase() === userAddress.toLowerCase();
                        return (
                          <div
                            key={inv.id}
                            className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                          >
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-sm text-slate-900">
                                Advance #{inv.id} (Simulated)
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                {inv.status}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-slate-600">
                              <div>
                                <span className="block text-[11px] text-slate-400">Face Value</span>
                                <strong>${fv.toFixed(2)}</strong>
                              </div>
                              <div>
                                <span className="block text-[11px] text-slate-400">Discount</span>
                                <strong>{inv.discountBps / 100}%</strong>
                              </div>
                              <div>
                                <span className="block text-[11px] text-slate-400">15% Buffer</span>
                                <strong>${resv.toFixed(2)}</strong>
                              </div>
                            </div>
                            {inv.status === "Listed" && (
                              <button
                                onClick={() => handleInvestorFundFromOwnWallet(inv)}
                                disabled={!!busy || isParticipant}
                                className="w-full py-2 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                              >
                                {isParticipant
                                  ? "Cannot fund your own advance"
                                  : `Fund $${adv.toFixed(2)} USDC`}
                              </button>
                            )}
                            {inv.status === "Funded" && (
                              <button
                                onClick={() => handleClientRepayFromOwnWallet(inv)}
                                disabled={!!busy}
                                className="w-full py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                              >
                                Repay ${fv.toFixed(2)} USDC
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* CLIENT TAB 4: TIP CREATORS */}
              {clientTab === "support" && (
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-pink-50 text-pink-700 border border-pink-200">
                      Direct Creator Support
                    </span>
                    <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                      <Heart className="w-5 h-5 text-pink-600" /> Tip or Subscribe to a Creator
                    </h2>
                    <div className="space-y-3 text-xs">
                      <input
                        value={tipRecipient}
                        onChange={(e) => setTipRecipient(e.target.value)}
                        placeholder="Creator 0x address..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={tipIsSub ? "sub" : "tip"}
                          onChange={(e) => setTipIsSub(e.target.value === "sub")}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="tip">One-Time Tip</option>
                          <option value="sub">Monthly Subscription</option>
                        </select>
                        <input
                          type="number"
                          value={tipAmount}
                          onChange={(e) => setTipAmount(Number(e.target.value))}
                          className="px-3 py-2 rounded-lg border border-slate-300"
                        />
                      </div>
                      <input
                        value={tipMemo}
                        onChange={(e) => setTipMemo(e.target.value)}
                        placeholder="Message or tier name"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                      <button
                        onClick={handleSendTipFromWallet}
                        disabled={!!busy}
                        className="w-full py-2.5 rounded-lg bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:opacity-50"
                      >
                        Send ${tipAmount} USDC Directly
                      </button>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                    <h2 className="text-lg font-bold text-slate-900">Recent Tips &amp; Receipts</h2>
                    {onchainReceipts.length === 0 ? (
                      <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                        No recent receipts yet.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-72 overflow-y-auto">
                        {onchainReceipts.map((r, idx) => (
                          <div
                            key={`${r.txHash}-${idx}`}
                            className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="truncate">
                              <span className="font-bold text-slate-900">
                                {r.paymentType} · ${r.amountUsdc}
                              </span>{" "}
                              <span className="text-slate-500">
                                ({shortAddr(r.payer)} → {shortAddr(r.recipient)}) · {r.memo}
                              </span>
                            </div>
                            {r.txHash && (
                              <a
                                href={`${BASESCAN_TX_URL}${r.txHash}`}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 text-blue-700 font-semibold underline"
                              >
                                Tx ↗
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ==================== WORKER / CREATOR MODE ==================== */}
          {roleMode === "worker" && activeTab === "onboard" && (
            <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Testnet Welcome Drop
                </span>
                <h2 className="text-xl font-bold text-slate-900">
                  Your WorkChain Wallet
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Claim your one-time <strong>1,000 MockUSDC</strong> welcome drop to test
                  escrow, creator tips, invoice advances, and your AI assistant on Base Sepolia.
                </p>

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    onClick={() => handleFaucet(1000)}
                    disabled={!!busy || dropClaimed}
                    className={`px-4 py-2.5 rounded-lg text-xs font-semibold transition ${
                      dropClaimed
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default"
                        : "bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
                    }`}
                  >
                    {dropClaimed
                      ? "One-Time 1,000 MockUSDC Drop Claimed ✓"
                      : "Claim One-Time 1,000 MockUSDC Drop"}
                  </button>
                  <button
                    onClick={() => setRampModal("onramp")}
                    className="px-3.5 py-2.5 rounded-lg bg-slate-50 text-slate-600 border border-slate-200 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1.5"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Fiat Onramp
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                      Coming Soon
                    </span>
                  </button>
                  <button
                    onClick={() => setRampModal("offramp")}
                    className="px-3.5 py-2.5 rounded-lg bg-slate-50 text-slate-600 border border-slate-200 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1.5"
                  >
                    <Building2 className="w-3.5 h-3.5" /> Bank Offramp
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                      Coming Soon
                    </span>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col justify-between space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 mb-3">Account Summary</h2>
                  <div className="space-y-3 text-xs">
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Account</span>
                        <span className="font-semibold text-slate-900">
                          {user?.email?.address || user?.google?.email || "Connected Wallet"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Wallet</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <CopyAddress
                            address={userAddress}
                            className="font-bold text-blue-700"
                          />
                          <a
                            href={`${BASESCAN_ADDR_URL}${userAddress}`}
                            target="_blank"
                            rel="noreferrer"
                            title="View on BaseScan"
                            className="text-blue-700 hover:text-blue-900 shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Balance</span>
                        <span className="font-bold text-slate-900">${usdcBalance} USDC</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Starter Gas</span>
                        <span className="font-semibold text-emerald-700">
                          Sponsored
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setActiveTab("zk")}
                  className="w-full py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition"
                >
                  Continue to Skill Verification →
                </button>
              </div>
            </div>
          )}

        {/* TAB 2: AI SKILL VERIFICATION */}
        {roleMode === "worker" && activeTab === "zk" && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
              <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-300">
                AI Skill Assessment
              </span>
              <h2 className="text-xl font-bold text-slate-900">
                Verify Your Skills Privately
              </h2>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Profession / Category
                  </label>
                  <select
                    value={selectedProfIdx}
                    onChange={(e) => setSelectedProfIdx(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {PROFESSIONS.map((p, idx) => (
                      <option key={p.category} value={idx}>
                        {p.label} (Onchain Tier: {tierName(verifiedTiers[p.category] || 0)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    1. Recent experience or portfolio highlights
                  </label>
                  <textarea
                    rows={2}
                    value={q1}
                    onChange={(e) => setQ1(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    2. Quality, licensing, or originality standards
                  </label>
                  <textarea
                    rows={2}
                    value={q2}
                    onChange={(e) => setQ2(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    3. Client / audience delivery process
                  </label>
                  <textarea
                    rows={2}
                    value={q3}
                    onChange={(e) => setQ3(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <label className="block font-semibold text-slate-700">
                    4. Proof: Upload CV / Resume (PDF, PNG/JPG, or TXT)
                  </label>
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,.png,.jpg,.jpeg,.webp"
                    onChange={(e) => setCvFile(e.target.files?.[0] || null)}
                    className="w-full text-[11px] text-slate-600 file:mr-2.5 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:bg-slate-900 file:text-white file:font-semibold"
                  />
                  {cvFile && (
                    <div className="text-[11px] text-emerald-700 font-medium">
                      Attached: {cvFile.name}
                    </div>
                  )}
                  <textarea
                    rows={2}
                    value={cvText}
                    onChange={(e) => setCvText(e.target.value)}
                    placeholder="Or paste your CV / portfolio links & credentials here..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                </div>

                <button
                  onClick={handleAiVetAndVerifyOnchain}
                  disabled={!userAddress || !!busy}
                  className="w-full py-2.5 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50 transition"
                >
                  Evaluate &amp; Verify Skills Privately
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">Verified Badge Status</h2>
                <a
                  href={`${BASESCAN_ADDR_URL}${addresses.ZKCredentialVerifier}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-blue-700 underline inline-flex items-center gap-1"
                >
                  {shortAddr(addresses.ZKCredentialVerifier)} <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="text-slate-500">
                  Live Base Sepolia Tier for{" "}
                  <strong>{PROFESSIONS[selectedProfIdx].label}</strong>:
                </div>
                <div className="text-base font-extrabold text-slate-900">
                  {tierName(activeOnchainTier)}
                </div>
              </div>

              {lastVetResult ? (
                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-emerald-950">
                  <div className="font-bold text-sm">
                    Assessment Score: {lastVetResult.score}/100 → {tierName(lastVetResult.tier)}
                  </div>
                  <p className="text-emerald-900">{lastVetResult.feedback}</p>
                  <div className="pt-2 border-t border-emerald-200 space-y-1 font-mono text-[11px]">
                    <div className="truncate">Issuer: {lastVetResult.issuer}</div>
                    <div className="truncate">Commitment: {lastVetResult.commitment}</div>
                    <div className="truncate">Nullifier: {lastVetResult.nullifier}</div>
                  </div>
                  <a
                    href={`${BASESCAN_TX_URL}${lastVetResult.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold underline text-emerald-800 pt-1"
                  >
                    View Verification Tx on BaseScan <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ) : (
                <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                  Submit your answers on the left to earn a private verified skill badge without
                  exposing personal documents.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ESCROW, OPEN JOBS & CREATOR TIPS */}
        {roleMode === "worker" && activeTab === "escrow" && (
          <div className="space-y-6">
            {/* Open Jobs Board for Workers */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Open Jobs Marketplace
                  </span>
                  <h2 className="text-lg font-bold text-slate-900 mt-1">
                    Browse &amp; Apply with Your Verified Badge
                  </h2>
                </div>
                <input
                  value={applyNote}
                  onChange={(e) => setApplyNote(e.target.value)}
                  placeholder="Short pitch note..."
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-full sm:w-64"
                />
              </div>

              <div className="grid md:grid-cols-3 gap-3">
                {jobs
                  .filter((j) => j.status === "Open")
                  .map((j) => {
                    const alreadyApplied = j.applicants.some(
                      (a) => a.address.toLowerCase() === userAddress.toLowerCase()
                    );
                    return (
                      <div
                        key={j.id}
                        className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3 text-xs"
                      >
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-bold text-slate-900">{j.title}</span>
                            <span className="shrink-0 font-bold text-blue-700">
                              ${j.budgetUsdc}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {j.categoryLabel} · {j.minTier > 0 ? `Min Tier ${j.minTier}` : "Open"}
                          </div>
                          <p className="text-slate-600">{j.description}</p>
                        </div>
                        {alreadyApplied ? (
                          <div className="flex gap-2">
                            <span className="flex-1 py-2 rounded-lg font-semibold text-center bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Applied ✓
                            </span>
                            <button
                              onClick={() => handleWithdrawApplication(j.id)}
                              disabled={!!busy}
                              className="px-3 py-2 rounded-lg font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Withdraw
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleApplyToJob(j.id)}
                            disabled={!!busy}
                            className="w-full py-2 rounded-lg font-semibold transition bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            Apply with Verified Badge
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200">
                  Milestone Escrow
                </span>
                <a
                  href={`${BASESCAN_ADDR_URL}${addresses.WorkPayRouter}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-blue-700 underline"
                >
                  {shortAddr(addresses.WorkPayRouter)}
                </a>
              </div>

              <h2 className="text-lg font-bold text-slate-900">
                My Escrow Milestones &amp; Deliverables
              </h2>

              {/* Pinata Deliverable Input */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-blue-700" /> Work Deliverable
                  (attached when clicking &ldquo;Submit Work&rdquo;)
                </div>
                <input
                  value={deliverableNote}
                  onChange={(e) => setDeliverableNote(e.target.value)}
                  placeholder="Deliverable summary or link"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
                <input
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="text-[11px] text-slate-600"
                />
              </div>

              {/* Onchain Milestones List */}
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {milestones.length === 0 && (
                  <div className="text-xs text-slate-500 text-center py-4">
                    No milestones onchain yet. Lock one above!
                  </div>
                )}
                {milestones.map((m) => {
                  const isWorker =
                    userAddress && m.worker.toLowerCase() === userAddress.toLowerCase();
                  const isClient =
                    userAddress && m.client.toLowerCase() === userAddress.toLowerCase();
                  const isDemoClient =
                    m.client.toLowerCase() === addresses.deployer.toLowerCase();
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs"
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-900">
                          #{m.id} · {m.title}
                        </span>
                        <span className="px-2 py-0.5 rounded font-semibold bg-slate-200 text-slate-800">
                          {m.status} · ${m.amountUsdc}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono flex flex-wrap items-center gap-1">
                        <span>Client:</span>
                        <CopyAddress address={m.client} />
                        <span>→ Worker:</span>
                        <CopyAddress address={m.worker} />
                      </div>
                      {m.deliverableUri && (() => {
                        const safeHref = m.deliverableUri.startsWith("ipfs://")
                          ? `https://gateway.pinata.cloud/ipfs/${m.deliverableUri.slice(7)}`
                          : /^https?:\/\//i.test(m.deliverableUri)
                          ? m.deliverableUri
                          : null;
                        return safeHref ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block font-mono text-[11px] text-blue-700 underline truncate"
                          >
                            {m.deliverableUri}
                          </a>
                        ) : (
                          <span className="block font-mono text-[11px] text-slate-600 truncate">
                            {m.deliverableUri}
                          </span>
                        );
                      })()}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {isWorker && (m.status === "Funded" || m.status === "Submitted") && (
                          <button
                            onClick={() => handleSubmitDeliverable(m.id)}
                            disabled={!!busy}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white font-semibold"
                          >
                            {m.status === "Submitted" ? "Update Deliverable" : "Submit Work"}
                          </button>
                        )}
                        {isWorker && m.status === "Funded" && (
                          <button
                            onClick={() => handleCancelFundedMilestone(m.id)}
                            disabled={!!busy}
                            className="px-2.5 py-1 rounded bg-slate-200 text-slate-800 font-semibold"
                          >
                            Cancel &amp; Refund
                          </button>
                        )}
                        {(isClient || isDemoClient) &&
                          (m.status === "Funded" ||
                            m.status === "Submitted" ||
                            m.status === "Disputed") && (
                            <button
                              onClick={() => handleClientApproveMilestone(m)}
                              disabled={!!busy}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                            >
                              Client: Approve &amp; Release
                            </button>
                          )}
                        {(isWorker || isClient) &&
                          (m.status === "Funded" || m.status === "Submitted") && (
                            <button
                              onClick={() => handleRaiseDispute(m.id, m.client)}
                              disabled={!!busy}
                              className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                            >
                              Raise Dispute
                            </button>
                          )}
                        {m.status === "Disputed" && (
                          <span className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                            Under Moderator Review
                          </span>
                        )}
                      </div>
                      {(isWorker || isClient) && (
                        <div className="pt-2 border-t border-slate-200/70">
                          <button
                            onClick={() => setOpenChatId(openChatId === m.id ? null : m.id)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {openChatId === m.id
                              ? "Hide Chat"
                              : `Chat with ${isWorker ? "Client" : "Worker"} (${(chats[String(m.id)] || []).length})`}
                          </button>
                          {openChatId === m.id && (
                            <div className="mt-2 p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                              <div className="max-h-36 overflow-y-auto space-y-1.5">
                                {(chats[String(m.id)] || []).length === 0 ? (
                                  <div className="text-[11px] text-slate-400">
                                    No messages yet. Start a conversation.
                                  </div>
                                ) : (
                                  (chats[String(m.id)] || []).map((msg) => {
                                    const mine =
                                      msg.senderAddress.toLowerCase() ===
                                      userAddress.toLowerCase();
                                    return (
                                      <div
                                        key={msg.id}
                                        className={`p-2 rounded-lg text-[11px] ${
                                          mine
                                            ? "bg-blue-50 text-blue-950 ml-4"
                                            : "bg-slate-100 text-slate-900 mr-4"
                                        }`}
                                      >
                                        <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                                          <span className="font-semibold">
                                            {mine ? "You" : msg.role}
                                          </span>
                                          <span>{msg.sentAt}</span>
                                        </div>
                                        {msg.text && <div>{msg.text}</div>}
                                        {msg.mediaUrl && (
                                          <a
                                            href={msg.mediaUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-1.5 block"
                                          >
                                            {msg.mediaType?.startsWith("image/") ||
                                            /\.(png|jpe?g|gif|webp)$/i.test(msg.mediaName || "") ? (
                                              <img
                                                src={msg.mediaUrl}
                                                alt={msg.mediaName || "attachment"}
                                                className="max-h-36 rounded-lg border border-slate-200 object-cover"
                                              />
                                            ) : (
                                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 underline text-[11px]">
                                                <Paperclip className="w-3 h-3" />
                                                {msg.mediaName || "View Attachment"}
                                              </span>
                                            )}
                                          </a>
                                        )}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                              {chatFile && (
                                <div className="flex items-center justify-between px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-[11px] text-blue-900">
                                  <span className="truncate">Attached: {chatFile.name}</span>
                                  <button
                                    type="button"
                                    onClick={() => setChatFile(null)}
                                    className="ml-2 font-bold text-rose-600"
                                  >
                                    ×
                                  </button>
                                </div>
                              )}
                              <div className="flex gap-1.5 items-center">
                                <label className="p-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-slate-600" title="Attach image or file">
                                  <Paperclip className="w-3.5 h-3.5" />
                                  <input
                                    type="file"
                                    className="hidden"
                                    onChange={(e) => setChatFile(e.target.files?.[0] || null)}
                                  />
                                </label>
                                <input
                                  value={chatInput}
                                  onChange={(e) => setChatInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSendChatMessage(m.id);
                                  }}
                                  placeholder="Type a message..."
                                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-[11px]"
                                />
                                <button
                                  onClick={() => handleSendChatMessage(m.id)}
                                  disabled={chatBusy || (!chatInput.trim() && !chatFile)}
                                  className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold text-[11px] disabled:opacity-50"
                                >
                                  {chatBusy ? "..." : "Send"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RoyaltyFlow Creator Tips */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
              <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-pink-50 text-pink-700 border border-pink-200">
                Creator Tips &amp; Subscriptions
              </span>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Heart className="w-5 h-5 text-pink-600" /> Direct Fan Support (Zero Platform Cut)
              </h2>

              {/* Creator Tip Link Builder & Total Received */}
              <div className="p-3.5 rounded-xl bg-pink-50/60 border border-pink-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">Your Creator Tip Page</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-pink-200 font-bold text-pink-700">
                    Total Received: $
                    {onchainReceipts
                      .filter((r) => r.recipient.toLowerCase() === userAddress.toLowerCase())
                      .reduce((sum, r) => sum + Number(r.amountUsdc || 0), 0)
                      .toFixed(2)}{" "}
                    USDC
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={creatorName}
                    onChange={(e) => setCreatorName(e.target.value)}
                    placeholder="Creator name"
                    className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={creatorDefaultTip}
                    onChange={(e) => setCreatorDefaultTip(Number(e.target.value))}
                    placeholder="Default $"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <input
                  value={creatorBio}
                  onChange={(e) => setCreatorBio(e.target.value)}
                  placeholder="Short bio for fans (e.g. Indie designer & podcaster)"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSaveCreatorProfile}
                    disabled={!!busy}
                    className="px-3 py-1.5 rounded-lg bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:opacity-50"
                  >
                    Save &amp; Create Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/creator/${userAddress}`;
                      navigator.clipboard?.writeText(url).catch(() => {});
                      setCreatorLinkCopied(true);
                      setTimeout(() => setCreatorLinkCopied(false), 1500);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold inline-flex items-center gap-1 hover:bg-slate-50"
                  >
                    {creatorLinkCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied Link
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy Fan Link
                      </>
                    )}
                  </button>
                  <Link
                    href={`/creator/${userAddress}`}
                    target="_blank"
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold inline-flex items-center gap-1 hover:bg-slate-800"
                  >
                    Open Page <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={tipIsSub ? "sub" : "tip"}
                    onChange={(e) => setTipIsSub(e.target.value === "sub")}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="tip">One-Time Fan Tip</option>
                    <option value="sub">Monthly Subscription</option>
                  </select>
                  <input
                    type="number"
                    value={tipAmount}
                    onChange={(e) => setTipAmount(Number(e.target.value))}
                    className="px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <input
                  value={tipMemo}
                  onChange={(e) => setTipMemo(e.target.value)}
                  placeholder="Fan message or tier name"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="font-semibold text-slate-700">
                    Send USDC from your wallet to a creator:
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={tipRecipient}
                      onChange={(e) => setTipRecipient(e.target.value)}
                      placeholder="Creator 0x address..."
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                    <button
                      onClick={handleSendTipFromWallet}
                      disabled={!userAddress || !!busy}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold"
                    >
                      Send
                    </button>
                  </div>
                </div>

                {/* Live Onchain PaymentReceipt Events */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] text-slate-500">
                    Recent Tips &amp; Receipts
                  </div>
                  {onchainReceipts.length === 0 ? (
                    <div className="text-slate-400 text-xs">
                      No recent receipts yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {onchainReceipts.map((r, idx) => (
                        <div
                          key={`${r.txHash}-${idx}`}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="truncate">
                            <span className="font-bold text-slate-900">
                              {r.paymentType} · ${r.amountUsdc}
                            </span>{" "}
                            <span className="text-slate-500 inline-flex flex-wrap items-center gap-1">
                              (<CopyAddress address={r.payer} /> → <CopyAddress address={r.recipient} />) · {r.memo}
                            </span>
                          </div>
                          {r.txHash && (
                            <a
                              href={`${BASESCAN_TX_URL}${r.txHash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="shrink-0 text-blue-700 font-semibold underline"
                            >
                              Tx ↗
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          </div>
        )}

        {/* TAB 4: INVOICE & ROYALTY ADVANCES */}
        {roleMode === "worker" && activeTab === "rwa" && (
          <div className="space-y-5">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                <strong>Testnet Notice:</strong> Invoices, royalty agreements, and repayments below
                execute onchain on Base Sepolia using testnet counterparty agreements.
              </span>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
                <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200">
                  Invoice &amp; Royalty Advances
                </span>
                <h2 className="text-lg font-bold text-slate-900">
                  Request Invoice / Royalty Advance
                </h2>
                <p className="text-xs text-slate-500">
                  Your verified tier ({tierName(activeOnchainTier)}) sets your fee rate
                  (Gold 4%, Silver 6%, Bronze 8%, Unverified 12%). 15% of the advance is held
                  in a safety reserve until repayment.
                </p>

                <div className="space-y-2.5 text-xs">
                  <select
                    value={rwaType}
                    onChange={(e) => setRwaType(Number(e.target.value) as 0 | 1)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value={0}>Client Invoice / Retainer</option>
                    <option value={1}>Creator Royalty Stream</option>
                  </select>
                  <input
                    type="number"
                    value={rwaFaceValue}
                    onChange={(e) => setRwaFaceValue(Number(e.target.value))}
                    placeholder="Face Value (USDC)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                  <button
                    onClick={handleMintInvoiceRwa}
                    disabled={!userAddress || !!busy}
                    className="w-full py-2.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                  >
                    Create &amp; List Advance
                  </button>
                </div>
              </div>

              <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900">
                    Active Advances &amp; 15% Safety Reserve
                  </h2>
                  <a
                    href={`${BASESCAN_ADDR_URL}${addresses.InvoiceRWAPool}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-blue-700 underline"
                  >
                    {shortAddr(addresses.InvoiceRWAPool)}
                  </a>
                </div>

                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {invoices.length === 0 && (
                    <div className="text-xs text-slate-500 text-center py-6">
                      No advances created yet. Create one on the left!
                    </div>
                  )}
                  {invoices.map((inv) => {
                    const fv = Number(formatUnits(inv.faceValueUnits, 6));
                    const adv = Number(formatUnits(inv.advanceUnits, 6));
                    const resv = Number(formatUnits(inv.reserveUnits, 6));
                    return (
                      <div
                        key={inv.id}
                        className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                      >
                        <div className="flex justify-between items-center">
                          <div>
                            <span className="font-bold text-sm text-slate-900">
                              Advance #{inv.id}
                            </span>
                            <span className="ml-2 px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-semibold">
                              {inv.assetType === 1 ? "Creator Royalty" : "Invoice / Retainer"}
                            </span>
                          </div>
                          <span className="px-2.5 py-1 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200">
                            {inv.status}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-slate-600">
                          <div>
                            <span className="block text-[11px] text-slate-400">Face Value</span>
                            <strong>${fv.toFixed(2)}</strong>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400">ZK Discount</span>
                            <strong>{inv.discountBps / 100}%</strong>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400">Advance</span>
                            <strong>${adv.toFixed(2)}</strong>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400">15% Reserve Held</span>
                            <strong>${resv.toFixed(2)}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          {inv.status === "Listed" && (
                            <>
                              <button
                                onClick={() => handleInvestorFundRwa(inv)}
                                disabled={!!busy}
                                className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold"
                              >
                                Pool Investor: Fund (${adv.toFixed(2)})
                              </button>
                              {userAddress &&
                                inv.worker.toLowerCase() === userAddress.toLowerCase() && (
                                  <button
                                    onClick={() => handleCancelInvoiceRwa(inv.id)}
                                    disabled={!!busy}
                                    className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-800 font-semibold"
                                  >
                                    Cancel Listing
                                  </button>
                                )}
                            </>
                          )}
                          {inv.status === "Funded" && (
                            <button
                              onClick={() => handleClientRepayRwa(inv)}
                              disabled={!!busy}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Simulate Client Repayment (${fv.toFixed(2)})
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: AI ASSISTANT VAULT */}
        {roleMode === "worker" && activeTab === "agent" && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-pink-50 text-pink-700 border border-pink-200">
                  Spending Guardrails
                </span>
                <a
                  href={`${BASESCAN_ADDR_URL}${addresses.AgentGuardrailVault}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-blue-700 underline"
                >
                  {shortAddr(addresses.AgentGuardrailVault)}
                </a>
              </div>

              <h2 className="text-xl font-bold text-slate-900">
                Your Isolated AI Ops Treasury Vault
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Vault Balance</span>
                  <strong className="text-sm">${vaultState?.balanceUsdc || "0.00"}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Per-Tx Cap</span>
                  <strong className="text-sm">${vaultState?.perTxUsdc || "500"}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Daily Spent</span>
                  <strong className="text-sm">
                    ${vaultState?.dailySpentUsdc || "0"} / ${vaultState?.dailyLimitUsdc || "1000"}
                  </strong>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Human Gate</span>
                  <strong className="text-sm">&gt; ${vaultState?.thresholdUsdc || "100"}</strong>
                </div>
              </div>

              {/* Vault Setup, Deposit, Withdraw & Kill-Switch */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(Number(e.target.value))}
                    className="w-28 px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                  <button
                    onClick={handleSetupAndDepositVault}
                    disabled={!userAddress || !!busy}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-blue-700 text-white font-semibold hover:bg-blue-800 disabled:opacity-50"
                  >
                    {vaultState?.configured ? "Deposit USDC to Vault" : "Initialize Vault & Deposit"}
                  </button>
                </div>

                {vaultState?.configured && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      type="number"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(Number(e.target.value))}
                      className="w-24 px-2.5 py-1 rounded border border-slate-300 bg-white"
                    />
                    <button
                      onClick={handleWithdrawVault}
                      disabled={!!busy}
                      className="px-3 py-1 rounded bg-slate-800 text-white font-semibold"
                    >
                      Withdraw
                    </button>
                    <button
                      onClick={handlePauseAgent}
                      disabled={!!busy}
                      className="px-3 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold inline-flex items-center gap-1"
                    >
                      <PauseCircle className="w-3.5 h-3.5" /> Emergency Pause AI
                    </button>
                  </div>
                )}
              </div>

              {/* Gemini Natural-Language Instruction */}
              <div className="space-y-2 text-xs">
                <label className="block font-semibold text-slate-700">
                  Ask your AI Assistant to pay a bill:
                </label>
                <div className="flex gap-2">
                  <input
                    value={agentPrompt}
                    onChange={(e) => setAgentPrompt(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300"
                    placeholder="e.g. Pay $250 to OpenAI API for annual credits"
                  />
                  <button
                    onClick={() => handleTriggerAiAgent(true)}
                    disabled={!userAddress || !!busy}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" /> Run AI
                  </button>
                </div>
              </div>

              {/* Direct Structured Trigger */}
              <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
                <div className="font-semibold text-slate-600">Or test guardrail limits directly:</div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={agentVendor}
                    onChange={(e) => setAgentVendor(e.target.value)}
                    placeholder="Vendor"
                    className="px-2.5 py-1.5 rounded border border-slate-300"
                  />
                  <input
                    type="number"
                    value={agentAmount}
                    onChange={(e) => setAgentAmount(Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded border border-slate-300"
                  />
                  <input
                    value={agentPurpose}
                    onChange={(e) => setAgentPurpose(e.target.value)}
                    placeholder="Purpose"
                    className="px-2.5 py-1.5 rounded border border-slate-300"
                  />
                </div>
                <button
                  onClick={() => handleTriggerAiAgent(false)}
                  disabled={!userAddress || !!busy}
                  className="w-full py-2 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-semibold hover:bg-slate-200"
                >
                  Submit Direct Agent Call (${agentAmount} to {agentVendor})
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
              {/* Vendor Allowlist Controls */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2">
                  Onchain Vendor Allowlist (Click to Toggle)
                </h3>
                <div className="flex flex-wrap gap-2 text-xs">
                  {KNOWN_VENDORS.map((v) => {
                    const allowed = !!allowlistMap[v];
                    return (
                      <button
                        key={v}
                        onClick={() => handleToggleVendor(v, !allowed)}
                        disabled={!userAddress || !!busy}
                        className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
                          allowed
                            ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                            : "bg-slate-50 border-slate-200 text-slate-500"
                        }`}
                      >
                        {v} {allowed ? "✓" : "+"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Human Approval Queue */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2">
                  Onchain Human Approval Queue (&gt; Threshold)
                </h3>
                <div className="space-y-2.5 max-h-72 overflow-y-auto">
                  {pendingReqs.length === 0 && (
                    <div className="p-4 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                      No queued requests yet. Ask the AI Agent to pay &gt; $100 (e.g., &ldquo;Pay
                      $250 to OpenAI API&rdquo;) to trigger the human approval gate!
                    </div>
                  )}
                  {pendingReqs.map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-900">
                          #{r.id} · {r.vendorLabel} · ${r.amountUsdc} USDC
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            r.status === "Approved"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "Pending"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <div className="text-slate-500">{r.purpose}</div>
                      {r.status === "Pending" && (
                        <div className="flex gap-2 pt-1">
                          <button
                            onClick={() => handleResolvePending(r.id, true)}
                            disabled={!!busy}
                            className="px-3 py-1 rounded bg-emerald-600 text-white font-semibold"
                          >
                            Human: Approve Onchain
                          </button>
                          <button
                            onClick={() => handleResolvePending(r.id, false)}
                            disabled={!!busy}
                            className="px-3 py-1 rounded bg-rose-600 text-white font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        </main>
      </div>

      {/* Fiat Onramp / Offramp · Coming Soon Modal */}
      {rampModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-300">
                Coming Soon
              </span>
              <button
                onClick={() => setRampModal(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Close ✕
              </button>
            </div>

            <h3 className="text-lg font-bold text-slate-900">
              {rampModal === "onramp"
                ? "Direct Card & Bank Fiat Onramp"
                : "Instant Local Bank Offramp"}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Direct fiat {rampModal === "onramp" ? "deposits" : "bank payouts"} are{" "}
              <strong>coming soon</strong> for mainnet launch. Use the{" "}
              <strong>+1,000 MockUSDC Faucet</strong> to test all flows onchain right now!
            </p>

            <button
              onClick={() => setRampModal(null)}
              className="w-full py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
