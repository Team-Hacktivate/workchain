import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import {
  assertNotBanned,
  CONTRACTS,
  publicClient,
  verifyAdminUser,
  verifyPrivyRequest,
  verifyPrivyUserOwnsAddress,
} from "@/lib/server-chain";
import { WORK_PAY_ROUTER_ABI } from "@/contracts/abis";

const CHAT_FILE = path.join(os.tmpdir(), "workchain-chat.json");
const REDIS_KEY = "workchain:chat:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

export interface ChatMessage {
  id: string;
  milestoneId: number;
  senderAddress: string;
  role: "Client" | "Worker" | "Admin";
  text: string;
  mediaUrl?: string;
  mediaName?: string;
  mediaType?: string;
  sentAt: string;
}

type ChatStore = Record<string, ChatMessage[]>;

async function readChatStore(): Promise<ChatStore> {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      const res = await fetch(`${REDIS_URL.replace(/\/$/, "")}/get/${REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.result === "string") {
          let parsed: unknown = JSON.parse(data.result);
          if (typeof parsed === "string") parsed = JSON.parse(parsed);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as ChatStore;
          }
        }
      }
    } catch {
      // Fallback to local file
    }
  }
  try {
    if (fs.existsSync(CHAT_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CHAT_FILE, "utf8"));
      if (raw && typeof raw === "object") return raw;
    }
  } catch {
    // Empty fallback
  }
  return {};
}

async function writeChatStore(store: ChatStore) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(store)]),
    });
  }
  try {
    fs.writeFileSync(CHAT_FILE, JSON.stringify(store, null, 2));
  } catch {
    // Ignore local fs write error in serverless
  }
}

export async function GET(req: NextRequest) {
  try {
    await verifyPrivyRequest(req);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unauthorized";
    return NextResponse.json({ error: msg }, { status: 401 });
  }
  const milestoneId = req.nextUrl.searchParams.get("milestoneId");
  const store = await readChatStore();
  if (milestoneId) {
    return NextResponse.json({
      ok: true,
      messages: store[String(milestoneId)] || [],
    });
  }
  return NextResponse.json({ ok: true, chats: store });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const milestoneId = Number(body.milestoneId);
    const senderAddress = String(body.senderAddress || "");
    const text = String(body.text || "").trim().slice(0, 600);
    const rawMediaUrl = String(body.mediaUrl || "").trim().slice(0, 500);
    const mediaUrl = /^https:\/\/gateway\.pinata\.cloud\/ipfs\/[A-Za-z0-9]+$/i.test(rawMediaUrl)
      ? rawMediaUrl
      : undefined;
    const mediaName = mediaUrl ? String(body.mediaName || "attachment").slice(0, 120) : undefined;
    const mediaType = mediaUrl ? String(body.mediaType || "").slice(0, 80) : undefined;

    if (!Number.isInteger(milestoneId) || milestoneId <= 0) {
      return NextResponse.json({ error: "Invalid milestoneId" }, { status: 400 });
    }
    if (!senderAddress || !isAddress(senderAddress)) {
      return NextResponse.json({ error: "Invalid senderAddress" }, { status: 400 });
    }
    if (!text && !mediaUrl) {
      return NextResponse.json({ error: "Message or attachment required" }, { status: 400 });
    }

    try {
      await verifyPrivyUserOwnsAddress(req, senderAddress);
      await assertNotBanned(senderAddress);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unauthorized";
      return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
    }

    const m = (await publicClient.readContract({
      address: CONTRACTS.WorkPayRouter,
      abi: WORK_PAY_ROUTER_ABI,
      functionName: "milestones",
      args: [BigInt(milestoneId)],
    })) as readonly [string, string, ...unknown[]];

    const clientAddr = String(m[0] || "").toLowerCase();
    const workerAddr = String(m[1] || "").toLowerCase();
    const caller = senderAddress.toLowerCase();

    let role: "Client" | "Worker" | "Admin";
    if (caller === clientAddr) {
      role = "Client";
    } else if (caller === workerAddr) {
      role = "Worker";
    } else {
      try {
        await verifyAdminUser(req);
        role = "Admin";
      } catch {
        return NextResponse.json(
          { error: "Only the milestone Client, Worker, or Admin can message here" },
          { status: 403 }
        );
      }
    }
    const store = await readChatStore();
    const key = String(milestoneId);
    const list = Array.isArray(store[key]) ? store[key] : [];

    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      milestoneId,
      senderAddress,
      role,
      text,
      ...(mediaUrl ? { mediaUrl, mediaName, mediaType } : {}),
      sentAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    list.push(msg);
    store[key] = list.slice(-100);
    await writeChatStore(store);

    return NextResponse.json({ ok: true, messages: store[key], chats: store });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to send message";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
