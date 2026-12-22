import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { Address, isAddress } from "viem";
import {
  assertNotBanned,
  CONTRACTS,
  publicClient,
  readModeration,
  verifyPrivyUserOwnsAddress,
} from "@/lib/server-chain";
import { ZK_VERIFIER_ABI } from "@/contracts/abis";

const JOBS_FILE = path.join(os.tmpdir(), "workchain-jobs.json");
const REDIS_KEY = "workchain:jobs:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

export interface JobApplicant {
  address: string;
  tier: number;
  note: string;
  appliedAt: string;
}

export interface JobListing {
  id: string;
  title: string;
  category: number;
  categoryLabel: string;
  budgetUsdc: number;
  minTier: number;
  description: string;
  clientAddress: string;
  status: "Open" | "Hired";
  applicants: JobApplicant[];
  createdAt: string;
}

const DEFAULT_JOBS: JobListing[] = [
  {
    id: "job-1",
    title: "SaaS Design System & Checkout Flow",
    category: 1,
    categoryLabel: "Designer",
    budgetUsdc: 600,
    minTier: 1,
    description: "Looking for a vetted UI designer to build a clean Figma component library.",
    clientAddress: "0x1D20A465Fc3b41ad29F50FF18A3562A3F21CD324",
    status: "Open",
    applicants: [],
    createdAt: "Today",
  },
  {
    id: "job-2",
    title: "Weekly Online CBT Therapy Sessions (4x)",
    category: 3,
    categoryLabel: "Therapist",
    budgetUsdc: 400,
    minTier: 1,
    description: "Seeking a verified therapist with private license credentials.",
    clientAddress: "0x1D20A465Fc3b41ad29F50FF18A3562A3F21CD324",
    status: "Open",
    applicants: [],
    createdAt: "Today",
  },
  {
    id: "job-3",
    title: "Podcast Intro Jingle & Mastering",
    category: 6,
    categoryLabel: "Artist / Creator",
    budgetUsdc: 250,
    minTier: 0,
    description: "Need a 30-second original audio intro for a weekly tech podcast.",
    clientAddress: "0x1D20A465Fc3b41ad29F50FF18A3562A3F21CD324",
    status: "Open",
    applicants: [],
    createdAt: "Today",
  },
];

async function readJobs(): Promise<JobListing[]> {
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
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {
      // Fallback to local file / defaults
    }
  }
  try {
    if (fs.existsSync(JOBS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(JOBS_FILE, "utf8"));
      if (Array.isArray(raw)) return raw;
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_JOBS;
}

async function writeJobs(jobs: JobListing[]) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(jobs)]),
    });
  }
  try {
    fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2));
  } catch {
    // Ignore local fs write error in read-only serverless environments
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, jobs: await readJobs() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    if (action === "create") {
      const { clientAddress, title, category, categoryLabel, budgetUsdc, minTier, description } =
        body;
      if (!clientAddress || !isAddress(clientAddress)) {
        return NextResponse.json({ error: "Invalid clientAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, clientAddress);
        await assertNotBanned(clientAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }

      const cleanTitle = String(title || "").trim();
      const budget = Number(budgetUsdc);
      if (!cleanTitle || !Number.isFinite(budget) || budget <= 0) {
        return NextResponse.json({ error: "Valid title and budget required" }, { status: 400 });
      }

      const jobs = await readJobs();
      const newJob: JobListing = {
        id: `job-${Date.now()}`,
        title: cleanTitle.slice(0, 120),
        category: Number(category) || 1,
        categoryLabel: String(categoryLabel || "General"),
        budgetUsdc: budget,
        minTier: Math.min(3, Math.max(0, Number(minTier) || 0)),
        description: String(description || "").slice(0, 400),
        clientAddress,
        status: "Open",
        applicants: [],
        createdAt: "Just now",
      };
      jobs.unshift(newJob);
      await writeJobs(jobs);
      return NextResponse.json({ ok: true, job: newJob, jobs });
    }

    if (action === "apply") {
      const { jobId, workerAddress, note } = body;
      if (!workerAddress || !isAddress(workerAddress)) {
        return NextResponse.json({ error: "Invalid workerAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, workerAddress);
        await assertNotBanned(workerAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }

      const jobs = await readJobs();
      const job = jobs.find((j) => j.id === jobId);
      if (!job || job.status !== "Open") {
        return NextResponse.json({ error: "Job is no longer open" }, { status: 404 });
      }
      if (job.clientAddress.toLowerCase() === workerAddress.toLowerCase()) {
        return NextResponse.json({ error: "Cannot apply to your own job" }, { status: 400 });
      }
      const rawOnchainTier = Number(
        await publicClient.readContract({
          address: CONTRACTS.ZKCredentialVerifier,
          abi: ZK_VERIFIER_ABI,
          functionName: "verifiedTier",
          args: [workerAddress as Address, job.category],
        })
      );
      const modStore = await readModeration();
      const adminTier =
        modStore[workerAddress.toLowerCase()]?.tierOverrides?.[String(job.category)]?.tier || 0;
      const onchainTier = Math.max(rawOnchainTier, adminTier);
      if (onchainTier < job.minTier) {
        return NextResponse.json(
          { error: `Requires at least Tier ${job.minTier} verification in ${job.categoryLabel}` },
          { status: 400 }
        );
      }
      if (job.applicants.some((a) => a.address.toLowerCase() === workerAddress.toLowerCase())) {
        return NextResponse.json({ error: "Already applied to this job" }, { status: 409 });
      }

      job.applicants.push({
        address: workerAddress,
        tier: onchainTier,
        note: String(note || "Ready to start immediately").slice(0, 240),
        appliedAt: "Just now",
      });
      await writeJobs(jobs);
      return NextResponse.json({ ok: true, jobs });
    }

    if (action === "markHired") {
      const { jobId, clientAddress } = body;
      if (!clientAddress || !isAddress(clientAddress)) {
        return NextResponse.json({ error: "Invalid clientAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, clientAddress);
        await assertNotBanned(clientAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }
      const jobs = await readJobs();
      const job = jobs.find((j) => j.id === jobId);
      if (job && job.clientAddress.toLowerCase() === clientAddress.toLowerCase()) {
        job.status = "Hired";
        await writeJobs(jobs);
      }
      return NextResponse.json({ ok: true, jobs });
    }

    if (action === "deleteJob") {
      const { jobId, clientAddress } = body;
      if (!clientAddress || !isAddress(clientAddress)) {
        return NextResponse.json({ error: "Invalid clientAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, clientAddress);
        await assertNotBanned(clientAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }
      const jobs = await readJobs();
      const idx = jobs.findIndex(
        (j) => j.id === jobId && j.clientAddress.toLowerCase() === clientAddress.toLowerCase()
      );
      if (idx === -1) {
        return NextResponse.json({ error: "Job not found or not owned by you" }, { status: 404 });
      }
      jobs.splice(idx, 1);
      await writeJobs(jobs);
      return NextResponse.json({ ok: true, jobs });
    }

    if (action === "removeApplicant") {
      const { jobId, clientAddress, workerAddress } = body;
      if (!clientAddress || !isAddress(clientAddress)) {
        return NextResponse.json({ error: "Invalid clientAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, clientAddress);
        await assertNotBanned(clientAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }
      const jobs = await readJobs();
      const job = jobs.find(
        (j) => j.id === jobId && j.clientAddress.toLowerCase() === clientAddress.toLowerCase()
      );
      if (!job) {
        return NextResponse.json({ error: "Job not found or not owned by you" }, { status: 404 });
      }
      job.applicants = job.applicants.filter(
        (a) => a.address.toLowerCase() !== String(workerAddress || "").toLowerCase()
      );
      await writeJobs(jobs);
      return NextResponse.json({ ok: true, jobs });
    }

    if (action === "withdrawApplication") {
      const { jobId, workerAddress } = body;
      if (!workerAddress || !isAddress(workerAddress)) {
        return NextResponse.json({ error: "Invalid workerAddress" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, workerAddress);
        await assertNotBanned(workerAddress);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }
      const jobs = await readJobs();
      const job = jobs.find((j) => j.id === jobId);
      if (!job) {
        return NextResponse.json({ error: "Job not found" }, { status: 404 });
      }
      job.applicants = job.applicants.filter(
        (a) => a.address.toLowerCase() !== workerAddress.toLowerCase()
      );
      await writeJobs(jobs);
      return NextResponse.json({ ok: true, jobs });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Job action failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
