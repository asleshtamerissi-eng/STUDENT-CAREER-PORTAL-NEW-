import { createHash, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

export interface StudentRecord {
  id: string;
  n: string;
  e: string;
  p: string;
  c: string;
  y: string;
  s?: string;
  i: string[];
  h: string;
  ne?: boolean;
  ns?: boolean;
}

export interface NoticeRecord {
  id: string;
  t: string;
  c: string;
  d: string;
  u: string;
  f?: number;
}

export interface DeliveryLogEntry {
  at: string;
  channel: "email" | "sms";
  to: string;
  studentId: string;
  noticeId: string;
  title: string;
  status: "sent" | "failed" | "skipped";
  detail: string;
}

const DEFAULT_AEH = "37ebba3a13664c33d606be3158062f8abb20ca6d1d22eadb8b5058eb2915885c";
const DEFAULT_ACH = "0b530155f07d18840be8450c9e2dbd4cf72f4432e6ce29326d85d2025ba0f98f";

const CATEGORY_LABELS: Record<string, string> = {
  sch: "Scholarship",
  crs: "Course",
  apt: "Aptitude",
  gov: "Govt job or exam",
  int: "Internship or job",
};

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function verifyAdminCredentials(email: string, password: string): boolean {
  const em = String(email || "").trim().toLowerCase();
  const pw = String(password || "");
  if (!em || !pw) return false;
  const targetEmailHash = Netlify.env.get("ADMIN_EMAIL_HASH") || DEFAULT_AEH;
  const targetCredHash = Netlify.env.get("ADMIN_CRED_HASH") || DEFAULT_ACH;
  return safeEqualHex(sha256Hex(em), targetEmailHash) && safeEqualHex(sha256Hex(em + pw), targetCredHash);
}

export function getPortalStore() {
  return getStore("scp-portal");
}

export async function readPortalArray<T>(key: string): Promise<T[]> {
  const store = getPortalStore();
  const data = await store.get(key, { type: "json" });
  return Array.isArray(data) ? (data as T[]) : [];
}

export function daysUntil(dateStr: string): number {
  const today = new Date().toISOString().slice(0, 10);
  const target = new Date(dateStr + "T00:00:00Z").getTime();
  const base = new Date(today + "T00:00:00Z").getTime();
  return Math.round((target - base) / 86400000);
}

export function urgencyLabel(daysLeft: number): string {
  if (daysLeft < 0) return "Closed";
  if (daysLeft === 0) return "Closes TODAY";
  if (daysLeft === 1) return "Closes TOMORROW";
  return `Closes in ${daysLeft} days`;
}

export function normalizePhone(raw: string): string {
  const cleaned = String(raw || "").trim().replace(/[\s\-()]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) {
    const digits = cleaned.slice(1).replace(/\D/g, "");
    return digits.length >= 10 ? `+${digits}` : "";
  }
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) {
    const cc = Netlify.env.get("DEFAULT_COUNTRY_CODE") || "+91";
    return `${cc}${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }
  return "";
}

export function getProviderStatus() {
  const hasResend = Boolean(Netlify.env.get("RESEND_API_KEY"));
  const hasBrevo = Boolean(Netlify.env.get("BREVO_API_KEY"));
  const hasTwilio = Boolean(
    Netlify.env.get("TWILIO_ACCOUNT_SID") &&
      Netlify.env.get("TWILIO_AUTH_TOKEN") &&
      Netlify.env.get("TWILIO_FROM_NUMBER")
  );
  const hasFast2Sms = Boolean(Netlify.env.get("FAST2SMS_API_KEY"));

  return {
    emailProvider: hasResend ? "Resend" : hasBrevo ? "Brevo" : null,
    smsProvider: hasTwilio ? "Twilio" : hasFast2Sms ? "Fast2SMS" : null,
  };
}

async function sendEmail(to: string, subject: string, text: string, html: string): Promise<{ ok: boolean; detail: string }> {
  const resendKey = Netlify.env.get("RESEND_API_KEY");
  const brevoKey = Netlify.env.get("BREVO_API_KEY");
  const fromEmail = Netlify.env.get("ALERT_FROM_EMAIL") || "onboarding@resend.dev";
  const fromName = Netlify.env.get("ALERT_FROM_NAME") || "Student Career Portal";

  if (resendKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject,
        text,
        html,
      }),
    });
    if (!res.ok) {
      return { ok: false, detail: `Resend HTTP ${res.status}: ${await res.text()}` };
    }
    return { ok: true, detail: "Sent via Resend" };
  }

  if (brevoKey) {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
    });
    if (!res.ok) {
      return { ok: false, detail: `Brevo HTTP ${res.status}: ${await res.text()}` };
    }
    return { ok: true, detail: "Sent via Brevo" };
  }

  return {
    ok: false,
    detail: "Email provider not configured (set RESEND_API_KEY or BREVO_API_KEY in Netlify environment variables).",
  };
}

async function sendSms(toRaw: string, body: string): Promise<{ ok: boolean; detail: string }> {
  const to = normalizePhone(toRaw);
  if (!to) {
    return { ok: false, detail: "Invalid or missing mobile number." };
  }

  const sid = Netlify.env.get("TWILIO_ACCOUNT_SID");
  const token = Netlify.env.get("TWILIO_AUTH_TOKEN");
  const fromNumber = Netlify.env.get("TWILIO_FROM_NUMBER");

  if (sid && token && fromNumber) {
    const form = new URLSearchParams({ To: to, From: fromNumber, Body: body });
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });
    if (!res.ok) {
      return { ok: false, detail: `Twilio HTTP ${res.status}: ${await res.text()}` };
    }
    return { ok: true, detail: "Sent via Twilio" };
  }

  const fast2SmsKey = Netlify.env.get("FAST2SMS_API_KEY");
  if (fast2SmsKey) {
    const localTen = to.replace(/^\+91/, "").replace(/\D/g, "");
    const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
      method: "POST",
      headers: {
        authorization: fast2SmsKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        route: "q",
        message: body,
        numbers: localTen,
      }),
    });
    if (!res.ok) {
      return { ok: false, detail: `Fast2SMS HTTP ${res.status}: ${await res.text()}` };
    }
    return { ok: true, detail: "Sent via Fast2SMS" };
  }

  return {
    ok: false,
    detail: "SMS provider not configured (set TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN/TWILIO_FROM_NUMBER or FAST2SMS_API_KEY).",
  };
}

function escapeHtml(s: string): string {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}

export async function dispatchUrgentAlerts(options: {
  students: StudentRecord[];
  notices: NoticeRecord[];
  daysWindow?: number;
  noticeId?: string;
  customNote?: string;
  forceResend?: boolean;
}) {
  const daysWindow = Math.max(0, Math.min(30, Number(options.daysWindow ?? 3)));
  const todayKey = new Date().toISOString().slice(0, 10);
  const store = getPortalStore();
  const sentKeys = new Set<string>(await readPortalArray<string>("sent_keys"));
  const existingLogs = await readPortalArray<DeliveryLogEntry>("delivery_logs");
  const providers = getProviderStatus();

  const urgentNotices = options.notices
    .map((n) => ({ ...n, daysLeft: daysUntil(n.d) }))
    .filter((n) => {
      if (options.noticeId) return n.id === options.noticeId && n.daysLeft >= 0;
      return n.daysLeft >= 0 && n.daysLeft <= daysWindow;
    });

  let emailsSent = 0;
  let smsSent = 0;
  let failed = 0;
  let skipped = 0;
  const newLogs: DeliveryLogEntry[] = [];

  for (const notice of urgentNotices) {
    const label = urgencyLabel(notice.daysLeft);
    const catName = CATEGORY_LABELS[notice.c] || "Career";

    for (const student of options.students) {
      const interests = Array.isArray(student.i) ? student.i : [];
      if (interests.length > 0 && !interests.includes(notice.c)) {
        continue;
      }

      const subject = `Urgent ${catName} Alert: ${notice.t} (${label})`;
      const noteLine = options.customNote ? `\nNote: ${options.customNote}` : "";
      const textBody = `Hi ${student.n},\n\nReminder from Student Career Portal: "${notice.t}" (${catName}) ${label.toLowerCase()} on ${notice.d}.${noteLine}\n\nOfficial link: ${notice.u}\n`;
      const htmlBody = `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.5;color:#0F172A">
        <h2 style="color:#C2410C;margin:0 0 8px">Urgent Deadline / Exam Reminder</h2>
        <p>Hi <b>${escapeHtml(student.n)}</b>,</p>
        <p><b>${escapeHtml(notice.t)}</b> (${escapeHtml(catName)}) — <b style="color:#B91C1C">${escapeHtml(label)}</b> (${escapeHtml(notice.d)}).</p>
        ${options.customNote ? `<p>${escapeHtml(options.customNote)}</p>` : ""}
        <p><a href="${escapeHtml(notice.u)}" style="display:inline-block;padding:10px 16px;background:#1D4ED8;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Open Official Notice</a></p>
      </div>`;
      const smsBody = `Student Career Portal Alert: ${notice.t} (${catName}) ${label} (${notice.d}). Link: ${notice.u}`;

      if (student.ne !== false && student.e) {
        const dedupeKey = `email:${todayKey}:${student.id}:${notice.id}`;
        if (!options.forceResend && sentKeys.has(dedupeKey)) {
          skipped++;
        } else {
          const r = await sendEmail(student.e, subject, textBody, htmlBody);
          if (r.ok) {
            emailsSent++;
            sentKeys.add(dedupeKey);
          } else {
            failed++;
          }
          newLogs.push({
            at: new Date().toISOString(),
            channel: "email",
            to: student.e,
            studentId: student.id,
            noticeId: notice.id,
            title: notice.t,
            status: r.ok ? "sent" : "failed",
            detail: r.detail,
          });
        }
      }

      if (student.ns !== false && student.p) {
        const dedupeKey = `sms:${todayKey}:${student.id}:${notice.id}`;
        if (!options.forceResend && sentKeys.has(dedupeKey)) {
          skipped++;
        } else {
          const r = await sendSms(student.p, smsBody);
          if (r.ok) {
            smsSent++;
            sentKeys.add(dedupeKey);
          } else {
            failed++;
          }
          newLogs.push({
            at: new Date().toISOString(),
            channel: "sms",
            to: student.p,
            studentId: student.id,
            noticeId: notice.id,
            title: notice.t,
            status: r.ok ? "sent" : "failed",
            detail: r.detail,
          });
        }
      }
    }
  }

  const trimmedKeys = [...sentKeys].slice(-1000);
  const combinedLogs = [...newLogs, ...existingLogs].slice(0, 100);
  await store.setJSON("sent_keys", trimmedKeys);
  await store.setJSON("delivery_logs", combinedLogs);

  return {
    urgentCount: urgentNotices.length,
    studentCount: options.students.length,
    emailsSent,
    smsSent,
    failed,
    skipped,
    providers,
    logs: newLogs,
    recentLogs: combinedLogs.slice(0, 20),
  };
}
