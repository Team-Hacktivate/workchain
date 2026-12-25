import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { assertNotBanned, verifyPrivyUserOwnsAddress } from "@/lib/server-chain";

const CREATORS_FILE = path.join(os.tmpdir(), "workchain-creators.json");
const REDIS_KEY = "workchain:creators:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

export interface CreatorProfile {
  address: string;
  displayName: string;
  bio: string;
  defaultTipUsdc: number;
  updatedAt: string;
}

type CreatorStore = Record<string, CreatorProfile>;

async function readCreators(): Promise<CreatorStore> {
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
            return parsed as CreatorStore;
          }
        }
      }
    } catch {
      // Fallback
    }
  }
  try {
    if (fs.existsSync(CREATORS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CREATORS_FILE, "utf8"));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
    }
  } catch {
    // Empty
  }
  return {};
}

async function writeCreators(store: CreatorStore) {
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
    fs.writeFileSync(CREATORS_FILE, JSON.stringify(store, null, 2));
  } catch {
    // Ignore
  }
}

export async function GET(req: NextRequest) {
  const address = (req.nextUrl.searchParams.get("address") || "").toLowerCase();
  const store = await readCreators();
  if (address) {
    return NextResponse.json({ ok: true, profile: store[address] || null });
  }
  return NextResponse.json({ ok: true, profiles: store });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const address = String(body.address || "").trim();
    if (!address || !isAddress(address)) {
      return NextResponse.json({ error: "Invalid creator address" }, { status: 400 });
    }
    try {
      await verifyPrivyUserOwnsAddress(req, address);
      await assertNotBanned(address);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unauthorized";
      return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
    }

    const displayName = String(body.displayName || "").trim().slice(0, 80);
    const bio = String(body.bio || "").trim().slice(0, 280);
    const defaultTipUsdc = Math.max(1, Number(body.defaultTipUsdc) || 10);

    const store = await readCreators();
    const profile: CreatorProfile = {
      address,
      displayName: displayName || `Creator ${address.slice(0, 6)}...${address.slice(-4)}`,
      bio: bio || "Supporting independent work directly on WorkChain.",
      defaultTipUsdc,
      updatedAt: new Date().toISOString(),
    };
    store[address.toLowerCase()] = profile;
    await writeCreators(store);

    return NextResponse.json({ ok: true, profile });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to save creator profile";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
