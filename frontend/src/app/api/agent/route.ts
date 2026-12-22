import { NextRequest, NextResponse } from "next/server";
import { Address, isAddress, keccak256, toHex } from "viem";
import {
  cleanJsonText,
  CONTRACTS,
  getDeployerAccount,
  getDeployerWalletClient,
  publicClient,
  safeUsdcUnits,
  verifyPrivyUserOwnsAddress,
  withDeployerLock,
} from "@/lib/server-chain";
import { AGENT_VAULT_ABI } from "@/contracts/abis";

function vendorNameToAddress(name: string): Address {
  const hash = keccak256(toHex(`workchain-vendor:${name.trim().toLowerCase()}`));
  return `0x${hash.slice(26)}` as Address;
}

async function parsePromptWithGemini(prompt: string) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  const sys = `Extract a payment instruction from the user's request for an AI Ops Treasury Agent.
Known vendors include: "Figma Pro", "OpenAI API", "Cloudflare Hosting", "SimplePractice EHR", "Spotify DistroKit" (or keep whatever vendor name the user specifies).
Return ONLY valid JSON:
{"vendor": "Figma Pro", "amountUsdc": 15, "purpose": "Monthly design seat", "reasoning": "1 short sentence explaining the agent's action."}`;

  const models = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
  ];
  try {
    const listRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
    );
    if (listRes.ok) {
      const listData = await listRes.json();
      const discovered = (listData?.models || [])
        .filter((m: { supportedGenerationMethods?: string[]; name?: string }) =>
          m.supportedGenerationMethods?.includes("generateContent")
        )
        .map((m: { name?: string }) => String(m.name || "").replace(/^models\//, ""))
        .filter((n: string) => n.includes("flash") || n.includes("pro"));
      for (const d of discovered) {
        if (!models.includes(d)) models.unshift(d);
      }
    }
  } catch {
    // Use static fallback list
  }

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${sys}\n\nUser instruction: ${prompt.slice(0, 500)}` }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      }
    );
    if (!res.ok) continue;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    try {
      return JSON.parse(cleanJsonText(text));
    } catch {
      continue;
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      vaultOwner,
      prompt,
      vendor: rawVendor,
      amountUsdc: rawAmount,
      purpose: rawPurpose,
    } = body as {
      vaultOwner?: string;
      prompt?: string;
      vendor?: string;
      amountUsdc?: number;
      purpose?: string;
    };

    if (!vaultOwner || !isAddress(vaultOwner)) {
      return NextResponse.json({ error: "Valid vaultOwner address required" }, { status: 400 });
    }

    try {
      await verifyPrivyUserOwnsAddress(req, vaultOwner);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unauthorized";
      const code = msg.startsWith("Forbidden") ? 403 : 401;
      return NextResponse.json({ error: msg }, { status: code });
    }

    let vendor = (rawVendor || "Figma Pro").trim();
    let amountUsdc = Number(rawAmount) || 15;
    let purpose = (rawPurpose || "Work subscription").trim() || "Work subscription";
    let reasoning = `AI Agent submitting $${amountUsdc} USDC payment to ${vendor}.`;

    if (prompt && prompt.trim()) {
      const parsed = await parsePromptWithGemini(prompt.trim());
      if (parsed) {
        vendor = String(parsed.vendor || vendor).trim();
        amountUsdc = Number(parsed.amountUsdc) || amountUsdc;
        purpose = String(parsed.purpose || purpose).trim() || "Work subscription";
        reasoning = String(parsed.reasoning || reasoning);
      }
    }

    const vendorAddress = vendorNameToAddress(vendor);
    const amountUnits = safeUsdcUnits(amountUsdc);
    const agentAccount = getDeployerAccount();

    const txHash = await withDeployerLock(async () => {
      const wallet = getDeployerWalletClient();
      const hash = await wallet.writeContract({
        address: CONTRACTS.AgentGuardrailVault,
        abi: AGENT_VAULT_ABI,
        functionName: "executeAgentPayment",
        args: [vaultOwner as Address, vendorAddress, amountUnits, purpose],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      return hash;
    });

    return NextResponse.json({
      ok: true,
      txHash,
      agentAddress: agentAccount.address,
      vendor,
      vendorAddress,
      amountUsdc,
      purpose,
      reasoning,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Agent payment reverted onchain";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
