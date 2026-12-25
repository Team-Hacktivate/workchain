import fs from "fs";
import os from "os";
import path from "path";
import tls from "tls";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { verifyPrivyRequest, verifyPrivyUserOwnsAddress } from "@/lib/server-chain";

const EMAILS_FILE = path.join(os.tmpdir(), "workchain-emails.json");
const WELCOMED_FILE = path.join(os.tmpdir(), "workchain-welcomed.json");
const REDIS_KEY = "workchain:emails:v1";
const WELCOMED_REDIS_KEY = "workchain:welcomed:v1";
const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

type EmailMap = Record<string, string>;

async function readWelcomed(): Promise<string[]> {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      const res = await fetch(`${REDIS_URL.replace(/\/$/, "")}/get/${WELCOMED_REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.result === "string") {
          let parsed: unknown = JSON.parse(data.result);
          if (typeof parsed === "string") parsed = JSON.parse(parsed);
          if (Array.isArray(parsed)) return parsed as string[];
        }
      }
    } catch {
      // Fallback
    }
  }
  try {
    if (fs.existsSync(WELCOMED_FILE)) {
      const raw = JSON.parse(fs.readFileSync(WELCOMED_FILE, "utf8"));
      if (Array.isArray(raw)) return raw;
    }
  } catch {
    // Empty
  }
  return [];
}

async function writeWelcomed(list: string[]) {
  if (REDIS_URL && REDIS_TOKEN) {
    await fetch(REDIS_URL.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", WELCOMED_REDIS_KEY, JSON.stringify(list)]),
    });
  }
  try {
    fs.writeFileSync(WELCOMED_FILE, JSON.stringify(list, null, 2));
  } catch {
    // Ignore
  }
}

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

function shortWallet(addr: string) {
  return addr.length > 12 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr;
}

function escapeHtml(str: string) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderWorkChainEmail(opts: {
  badge: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}) {
  const ctaLabel = opts.ctaLabel || "Open WorkChain";
  const ctaUrl = opts.ctaUrl || "https://www.useworkchain.online/app";
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;background:#0f172a;color:#ffffff;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="font-size:17px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">
              <img src="https://www.useworkchain.online/images/logo.png" width="28" height="28" alt="WorkChain" style="display:inline-block;vertical-align:middle;border-radius:7px;margin-right:10px;" />
              <span style="vertical-align:middle;">WorkChain</span>
            </td>
            <td align="right">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#1e293b;border:1px solid #334155;color:#93c5fd;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">
                ${escapeHtml(opts.badge)}
              </span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:800;color:#0f172a;">
          ${escapeHtml(opts.heading)}
        </h1>
        <div style="font-size:14px;line-height:1.65;color:#334155;">
          ${opts.bodyHtml}
        </div>
        <div style="margin-top:24px;">
          <a href="${ctaUrl}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:700;">
            ${escapeHtml(ctaLabel)} &rarr;
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
        WorkChain &middot; Global Talent &amp; Creator Payments &middot;
        <a href="https://www.useworkchain.online" style="color:#2563eb;text-decoration:none;">useworkchain.online</a>
      </td>
    </tr>
  </table>
</body>
</html>`;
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
      const welcomed = await readWelcomed();
      const addrLower = address.toLowerCase();
      const alreadyWelcomed =
        Boolean(map[addrLower]) ||
        welcomed.includes(addrLower) ||
        welcomed.includes(email);

      map[addrLower] = email;
      await writeEmailMap(map);

      if (!alreadyWelcomed) {
        const nextWelcomed = Array.from(new Set([...welcomed, addrLower, email]));
        await writeWelcomed(nextWelcomed);
        const shortAddr = shortWallet(address);
        await sendEmail({
          to: email,
          subject: "Welcome to WorkChain!",
          text: `Welcome to WorkChain! Your wallet (${shortAddr}) is ready. Open WorkChain: https://www.useworkchain.online/app`,
          html: renderWorkChainEmail({
            badge: "Account Ready",
            heading: "Welcome to WorkChain!",
            bodyHtml: `
              <p style="margin:0 0 14px;">Your account and embedded wallet are active and ready to use.</p>
              <div style="margin:0 0 16px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:12px;">
                <span style="color:#64748b;font-weight:600;">Wallet:</span>
                <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#0f172a;margin-left:6px;">${escapeHtml(shortAddr)}</span>
              </div>
              <ul style="margin:0;padding-left:18px;color:#334155;">
                <li style="margin-bottom:6px;"><strong>Verify your skills</strong> to earn a private, portable badge.</li>
                <li style="margin-bottom:6px;"><strong>Apply or hire</strong> with upfront escrow protection.</li>
                <li><strong>Send &amp; receive</strong> direct creator tips with zero platform cut.</li>
              </ul>
            `,
            ctaLabel: "Launch WorkChain",
          }),
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, isNewUser: !alreadyWelcomed });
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

      const html = renderWorkChainEmail({
        badge: "Notification",
        heading: subject,
        bodyHtml: `<p style="margin:0;">${escapeHtml(message).replace(/\n/g, "<br/>")}</p>`,
        ctaLabel: "View in WorkChain",
      });

      const result = await sendEmail({
        to: toEmail,
        subject,
        text: `${subject}\n\n${message}\n\nOpen WorkChain: https://www.useworkchain.online/app`,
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
