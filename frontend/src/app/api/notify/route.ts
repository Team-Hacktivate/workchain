import fs from "fs";
import os from "os";
import path from "path";
import tls from "tls";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { verifyPrivyRequest, verifyPrivyUserOwnsAddress } from "@/lib/server-chain";

const EMAILS_FILE = path.join(os.tmpdir(), "workchain-emails.json");
const REDIS_KEY = "workchain:emails:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

type EmailMap = Record<string, string>;

async function readEmailMap(): Promise<EmailMap> {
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
            return parsed as EmailMap;
          }
        }
      }
    } catch {
      // Fallback to local file
    }
  }
  try {
    if (fs.existsSync(EMAILS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(EMAILS_FILE, "utf8"));
      if (raw && typeof raw === "object") return raw;
    }
  } catch {
    // Empty fallback
  }
  return {};
}

async function writeEmailMap(map: EmailMap) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(map)]),
    });
  }
  try {
    fs.writeFileSync(EMAILS_FILE, JSON.stringify(map, null, 2));
  } catch {
    // Ignore local fs error in serverless
  }
}

async function sendViaGmailSmtp(opts: {
  user: string;
  pass: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const { user, pass, to, subject, text, html } = opts;
  const cleanPass = pass.replace(/\s+/g, "");
  const boundary = `wc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const rawMessage = [
    `From: WorkChain <${user}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@workchain.app>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text, "utf8").toString("base64"),
    "",
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html, "utf8").toString("base64"),
    "",
    `--${boundary}--`,
    ".",
  ].join("\r\n");

  await new Promise<void>((resolve, reject) => {
    const socket = tls.connect(465, "smtp.gmail.com", { servername: "smtp.gmail.com" });
    socket.setTimeout(12000);
    let buffer = "";
    let step = 0;

    const commands = [
      `EHLO workchain.app\r\n`,
      `AUTH LOGIN\r\n`,
      `${Buffer.from(user, "utf8").toString("base64")}\r\n`,
      `${Buffer.from(cleanPass, "utf8").toString("base64")}\r\n`,
      `MAIL FROM:<${user}>\r\n`,
      `RCPT TO:<${to}>\r\n`,
      `DATA\r\n`,
      `${rawMessage}\r\n`,
      `QUIT\r\n`,
    ];

    const fail = (err: Error) => {
      socket.destroy();
      reject(err);
    };

    socket.on("timeout", () => fail(new Error("Gmail SMTP timeout")));
    socket.on("error", fail);
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      if (!lines[lines.length - 1]) {
        const complete = lines.filter(Boolean);
        const last = complete[complete.length - 1];
        if (!last || last[3] === "-") return;
        const code = Number(last.slice(0, 3));
        buffer = "";
        if (code >= 400) {
          return fail(new Error(`SMTP ${code}: ${last}`));
        }
        if (step < commands.length) {
          socket.write(commands[step++]);
        } else {
          socket.end();
          resolve();
        }
      }
    });
  });
}

async function sendEmail(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; error?: string; skipped?: boolean }> {
  const gmailUser = (process.env.GMAIL_USER || "").trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || "").trim();
  if (gmailUser && gmailPass) {
    try {
      await sendViaGmailSmtp({ user: gmailUser, pass: gmailPass, ...opts });
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Gmail SMTP failed",
      };
    }
  }

  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const fromEmail =
    (process.env.RESEND_FROM_EMAIL || "").trim() ||
    "WorkChain <onboarding@resend.dev>";
  if (!resendKey) {
    return { ok: true, skipped: true };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [opts.to],
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    }),
  });
  if (!res.ok) {
    return { ok: false, error: await res.text() };
  }
  return { ok: true };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    if (action === "register") {
      const address = String(body.address || "");
      const email = String(body.email || "").trim().toLowerCase();
      if (!address || !isAddress(address)) {
        return NextResponse.json({ error: "Invalid address" }, { status: 400 });
      }
      if (!email || !email.includes("@")) {
        return NextResponse.json({ error: "Invalid email" }, { status: 400 });
      }
      try {
        await verifyPrivyUserOwnsAddress(req, address);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: msg.startsWith("Forbidden") ? 403 : 401 });
      }

      const map = await readEmailMap();
      const isNewUser = !map[address.toLowerCase()];
      map[address.toLowerCase()] = email;
      await writeEmailMap(map);

      if (isNewUser) {
        await sendEmail({
          to: email,
          subject: "Welcome to WorkChain!",
          text: `Welcome to WorkChain! Your Base Sepolia wallet (${address}) is ready. Open WorkChain: https://workchain-six.vercel.app/app`,
          html: `
            <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">
              <div style="font-weight:800;font-size:18px;margin-bottom:12px;">WorkChain</div>
              <div style="font-size:15px;font-weight:700;margin-bottom:8px;">Welcome aboard!</div>
              <p style="font-size:14px;line-height:1.6;color:#334155;margin:0 0 18px;">Your Base Sepolia wallet (${address}) is ready. You can now verify your skills, apply to open jobs, hire talent with upfront escrow, or support creators directly.</p>
              <a href="https://workchain-six.vercel.app/app" style="display:inline-block;padding:10px 18px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Open WorkChain App</a>
            </div>
          `,
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, isNewUser });
    }

    if (action === "send") {
      try {
        await verifyPrivyRequest(req);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: 401 });
      }

      const rawTarget = String(body.toAddress || "").trim();
      const toAddress = rawTarget.toLowerCase();
      const subject = String(body.subject || "WorkChain Update").slice(0, 140);
      const message = String(body.message || "").slice(0, 2000);

      if (!rawTarget || !message) {
        return NextResponse.json({ ok: true, skipped: true });
      }

      let toEmail: string | undefined;
      if (rawTarget === "ADMIN") {
        toEmail = (process.env.ADMIN_EMAIL || "")
          .split(",")
          .map((e) => e.trim().toLowerCase())
          .find(Boolean);
      } else if (isAddress(toAddress)) {
        const map = await readEmailMap();
        toEmail = map[toAddress];
      } else {
        return NextResponse.json({ ok: true, skipped: true });
      }

      if (!toEmail) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "Recipient email not registered",
        });
      }

      const html = `
        <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">
          <div style="font-weight:800;font-size:18px;margin-bottom:12px;">WorkChain</div>
          <div style="font-size:15px;font-weight:700;margin-bottom:8px;">${subject.replace(/</g, "&lt;")}</div>
          <p style="font-size:14px;line-height:1.6;color:#334155;margin:0 0 18px;">${message
            .replace(/</g, "&lt;")
            .replace(/\n/g, "<br/>")}</p>
          <a href="https://workchain-six.vercel.app/app" style="display:inline-block;padding:10px 18px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Open WorkChain App</a>
        </div>
      `;

      const result = await sendEmail({
        to: toEmail,
        subject,
        text: `${subject}\n\n${message}\n\nOpen WorkChain: https://workchain-six.vercel.app/app`,
        html,
      });

      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error }, { status: 502 });
      }

      return NextResponse.json({ ok: true, sent: !result.skipped });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Notification failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
