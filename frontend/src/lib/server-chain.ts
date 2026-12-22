import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { PrivyClient } from "@privy-io/server-auth";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  parseUnits,
  maxUint256,
  Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import addresses from "@/contracts/addresses.json";
import { MOCK_USDC_ABI } from "@/contracts/abis";

const RPC_URL = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";

let cachedPrivyClient: PrivyClient | null = null;

function getPrivyServerClient(): PrivyClient {
  if (cachedPrivyClient) return cachedPrivyClient;
  const appId = (
    process.env.PRIVY_APP_ID ||
    process.env.NEXT_PUBLIC_PRIVY_APP_ID ||
    ""
  ).trim();
  const appSecret = (process.env.PRIVY_APP_SECRET || "").trim();
  if (!appId || !appSecret) {
    throw new Error("PRIVY_APP_ID and PRIVY_APP_SECRET must be configured on the server");
  }
  cachedPrivyClient = new PrivyClient(appId, appSecret);
  return cachedPrivyClient;
}

export async function verifyPrivyRequest(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const cookieToken = req.cookies.get("privy-token")?.value || "";
  const token = bearer || cookieToken;

  if (!token) {
    throw new Error("Unauthorized: missing Privy session token");
  }

  const privy = getPrivyServerClient();
  return privy.verifyAuthToken(token);
}

export async function getAuthenticatedUserWallets(req: NextRequest): Promise<{
  userId: string;
  wallets: string[];
}> {
  const claims = await verifyPrivyRequest(req);
  const privy = getPrivyServerClient();
  const user = await privy.getUser(claims.userId);
  const wallets: string[] = [];

  for (const acc of user.linkedAccounts || []) {
    if ("address" in acc && typeof acc.address === "string") {
      wallets.push(acc.address.toLowerCase());
    }
  }
  return { userId: claims.userId, wallets };
}

export async function getAuthenticatedUserEmails(req: NextRequest): Promise<string[]> {
  const claims = await verifyPrivyRequest(req);
  const privy = getPrivyServerClient();
  const user = await privy.getUser(claims.userId);
  const emails: string[] = [];

  if (user.email?.address) emails.push(user.email.address.toLowerCase());
  if (user.google?.email) emails.push(user.google.email.toLowerCase());
  for (const acc of user.linkedAccounts || []) {
    if ("address" in acc && typeof acc.address === "string" && acc.address.includes("@")) {
      emails.push(acc.address.toLowerCase());
    }
    if ("email" in acc && typeof acc.email === "string" && acc.email.includes("@")) {
      emails.push(acc.email.toLowerCase());
    }
  }
  return Array.from(new Set(emails));
}

export async function verifyAdminUser(req: NextRequest): Promise<string> {
  const adminRaw = (process.env.ADMIN_EMAIL || "").trim();
  if (!adminRaw) {
    throw new Error("ADMIN_EMAIL is not configured on the server");
  }
  const allowed = adminRaw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const userEmails = await getAuthenticatedUserEmails(req);
  const matched = userEmails.find((e) => allowed.includes(e));
  if (!matched) {
    throw new Error("Forbidden: admin access required");
  }
  return matched;
}

export async function verifyPrivyUserOwnsAddress(
  req: NextRequest,
  targetAddress: string
): Promise<{ userId: string; wallets: string[] }> {
  const { userId, wallets } = await getAuthenticatedUserWallets(req);
  if (!wallets.includes(targetAddress.toLowerCase())) {
    throw new Error("Forbidden: target wallet does not belong to authenticated user");
  }
  return { userId, wallets };
}

export function cleanJsonText(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function getDeployerAccount() {
  const raw = (process.env.DEPLOYER_PRIVATE_KEY || "").trim();
  if (!raw) {
    throw new Error("DEPLOYER_PRIVATE_KEY is not configured on the server");
  }
  const hexKey = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`;
  return privateKeyToAccount(hexKey);
}

export const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http(RPC_URL),
});

export function getDeployerWalletClient() {
  const account = getDeployerAccount();
  return createWalletClient({
    account,
    chain: baseSepolia,
    transport: http(RPC_URL),
  });
}

export const CONTRACTS = {
  chainId: 84532,
  MockUSDC: addresses.MockUSDC as Address,
  ZKCredentialVerifier: addresses.ZKCredentialVerifier as Address,
  WorkPayRouter: addresses.WorkPayRouter as Address,
  InvoiceRWAPool: addresses.InvoiceRWAPool as Address,
  AgentGuardrailVault: addresses.AgentGuardrailVault as Address,
  deployer: addresses.deployer as Address,
};

// Sequential mutex so concurrent API calls using deployerAccount never collide on Base Sepolia nonces
let deployerQueue: Promise<unknown> = Promise.resolve();

export function withDeployerLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = deployerQueue.then(fn, fn);
  deployerQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

const CLAIMS_FILE = path.join(os.tmpdir(), "workchain-faucet-claims.json");
const CLAIMS_REDIS_KEY = "workchain:claims:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

export interface ClaimsStore {
  users: string[];
  addresses: string[];
  ethUsers: string[];
  ethAddresses: string[];
}

export async function readClaims(): Promise<ClaimsStore> {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      const res = await fetch(`${REDIS_URL.replace(/\/$/, "")}/get/${CLAIMS_REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.result === "string") {
          let raw: unknown = JSON.parse(data.result);
          if (typeof raw === "string") raw = JSON.parse(raw);
          if (raw && typeof raw === "object") {
            const obj = raw as Record<string, unknown>;
            return {
              users: Array.isArray(obj.users) ? (obj.users as string[]) : [],
              addresses: Array.isArray(obj.addresses) ? (obj.addresses as string[]) : [],
              ethUsers: Array.isArray(obj.ethUsers) ? (obj.ethUsers as string[]) : [],
              ethAddresses: Array.isArray(obj.ethAddresses) ? (obj.ethAddresses as string[]) : [],
            };
          }
        }
      }
    } catch {
      // Fallback to local file
    }
  }
  try {
    if (fs.existsSync(CLAIMS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CLAIMS_FILE, "utf8"));
      return {
        users: Array.isArray(raw.users) ? raw.users : [],
        addresses: Array.isArray(raw.addresses) ? raw.addresses : [],
        ethUsers: Array.isArray(raw.ethUsers) ? raw.ethUsers : [],
        ethAddresses: Array.isArray(raw.ethAddresses) ? raw.ethAddresses : [],
      };
    }
  } catch {
    // Fallback to empty store
  }
  return { users: [], addresses: [], ethUsers: [], ethAddresses: [] };
}

export async function writeClaims(store: ClaimsStore) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", CLAIMS_REDIS_KEY, JSON.stringify(store)]),
    });
  }
  try {
    fs.writeFileSync(CLAIMS_FILE, JSON.stringify(store, null, 2));
  } catch {
    // Ignore local fs error in serverless
  }
}

export async function ensureGasSponsoredUnlocked(
  userId: string,
  userAddress: Address
): Promise<string | null> {
  const addrLower = userAddress.toLowerCase();
  const store = await readClaims();
  if (store.ethUsers.includes(userId) || store.ethAddresses.includes(addrLower)) {
    return null;
  }

  const bal = await publicClient.getBalance({ address: userAddress });
  const minThreshold = parseEther("0.00015");
  if (bal >= minThreshold) {
    return null;
  }

  const wallet = getDeployerWalletClient();
  const hash = await wallet.sendTransaction({
    to: userAddress,
    value: parseEther("0.0004"),
  });
  await publicClient.waitForTransactionReceipt({ hash });

  const updated = await readClaims();
  if (!updated.ethUsers.includes(userId)) updated.ethUsers.push(userId);
  if (!updated.ethAddresses.includes(addrLower)) updated.ethAddresses.push(addrLower);
  await writeClaims(updated);
  return hash;
}

export function ensureGasSponsored(
  userId: string,
  userAddress: Address
): Promise<string | null> {
  return withDeployerLock(() => ensureGasSponsoredUnlocked(userId, userAddress));
}

const MOD_FILE = path.join(os.tmpdir(), "workchain-moderation.json");
const MOD_REDIS_KEY = "workchain:moderation:v1";

export interface UserModerationRecord {
  status: "Active" | "Flagged" | "Banned";
  reason?: string;
  updatedAt?: string;
  tierOverrides?: Record<string, { tier: number; score: number }>;
}

export type ModerationStore = Record<string, UserModerationRecord>;

export async function readModeration(): Promise<ModerationStore> {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      const res = await fetch(`${REDIS_URL.replace(/\/$/, "")}/get/${MOD_REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.result === "string") {
          let raw: unknown = JSON.parse(data.result);
          if (typeof raw === "string") raw = JSON.parse(raw);
          if (raw && typeof raw === "object" && !Array.isArray(raw)) {
            return raw as ModerationStore;
          }
        }
      }
    } catch {
      // Fallback to local file
    }
  }
  try {
    if (fs.existsSync(MOD_FILE)) {
      const raw = JSON.parse(fs.readFileSync(MOD_FILE, "utf8"));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
    }
  } catch {
    // Empty fallback
  }
  return {};
}

export async function writeModeration(store: ModerationStore) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", MOD_REDIS_KEY, JSON.stringify(store)]),
    });
  }
  try {
    fs.writeFileSync(MOD_FILE, JSON.stringify(store, null, 2));
  } catch {
    // Ignore local fs error
  }
}

export async function assertNotBanned(address: string) {
  const store = await readModeration();
  const rec = store[address.toLowerCase()];
  if (rec?.status === "Banned") {
    throw new Error(
      `Forbidden: account suspended${rec.reason ? ` (${rec.reason})` : ""}`
    );
  }
}

export async function ensureDeployerUsdcAndAllowanceUnlocked(
  neededUnits: bigint,
  spender?: Address
) {
  const wallet = getDeployerWalletClient();
  const bal = await publicClient.readContract({
    address: CONTRACTS.MockUSDC,
    abi: MOCK_USDC_ABI,
    functionName: "balanceOf",
    args: [wallet.account.address],
  });

  if (bal < neededUnits) {
    const mintHash = await wallet.writeContract({
      address: CONTRACTS.MockUSDC,
      abi: MOCK_USDC_ABI,
      functionName: "faucet",
      args: [parseUnits("10000", 6)],
    });
    await publicClient.waitForTransactionReceipt({ hash: mintHash });
  }

  if (spender) {
    const allowance = await publicClient.readContract({
      address: CONTRACTS.MockUSDC,
      abi: MOCK_USDC_ABI,
      functionName: "allowance",
      args: [wallet.account.address, spender],
    });
    if (allowance < neededUnits) {
      const appHash = await wallet.writeContract({
        address: CONTRACTS.MockUSDC,
        abi: MOCK_USDC_ABI,
        functionName: "approve",
        args: [spender, maxUint256],
      });
      await publicClient.waitForTransactionReceipt({ hash: appHash });
    }
  }
}

export function safeUsdcUnits(val: number | string): bigint {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("Amount must be greater than 0");
  }
  return parseUnits(num.toFixed(6), 6);
}
