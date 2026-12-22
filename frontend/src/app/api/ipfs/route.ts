import { NextRequest, NextResponse } from "next/server";
import { verifyPrivyRequest } from "@/lib/server-chain";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req: NextRequest) {
  try {
    await verifyPrivyRequest(req);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unauthorized";
    return NextResponse.json({ error: msg }, { status: 401 });
  }

  try {
    const jwt = (process.env.PINATA_JWT || "")
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!jwt) {
      return NextResponse.json({ error: "PINATA_JWT not configured" }, { status: 500 });
    }
    const groupId = (process.env.PINATA_GROUP_ID || "").trim();

    const contentType = req.headers.get("content-type") || "";
    let fileToUpload: File;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const uploaded = form.get("file");
      if (!uploaded || !(uploaded instanceof File)) {
        return NextResponse.json({ error: "No file provided" }, { status: 400 });
      }
      if (uploaded.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: "File exceeds 10 MB upload limit" },
          { status: 413 }
        );
      }
      fileToUpload = uploaded;
    } else {
      const body = await req.json();
      const payload = JSON.stringify(
        {
          deliverable: String(body.note || "WorkChain Milestone Deliverable").slice(0, 4000),
          url: String(body.url || "").slice(0, 1000),
          submittedAt: new Date().toISOString(),
        },
        null,
        2
      );
      fileToUpload = new File([payload], "deliverable.json", {
        type: "application/json",
      });
    }

    const pinataForm = new FormData();
    pinataForm.append("file", fileToUpload);
    if (groupId) {
      pinataForm.append("pinataOptions", JSON.stringify({ groupId }));
    }

    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
      body: pinataForm,
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Pinata upload failed (${res.status}): ${errText}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    const cid = data.IpfsHash;

    return NextResponse.json({
      ok: true,
      cid,
      uri: `ipfs://${cid}`,
      gatewayUrl: `https://gateway.pinata.cloud/ipfs/${cid}`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "IPFS upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
