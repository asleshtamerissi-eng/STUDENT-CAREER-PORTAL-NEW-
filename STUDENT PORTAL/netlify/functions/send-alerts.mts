import type { Config } from "@netlify/functions";
import {
  dispatchUrgentAlerts,
  getPortalStore,
  readPortalArray,
  verifyAdminCredentials,
  type NoticeRecord,
  type StudentRecord,
} from "./lib/notify.mts";

export default async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!verifyAdminCredentials(String(body.adminEmail || ""), String(body.adminPassword || ""))) {
    return Response.json({ error: "Invalid admin email or password. Enter your admin password to authorize sending alerts." }, { status: 401 });
  }

  const store = getPortalStore();
  let students = await readPortalArray<StudentRecord>("students");
  let notices = await readPortalArray<NoticeRecord>("notices");

  if (Array.isArray(body.notices) && body.notices.length > 0) {
    notices = body.notices as NoticeRecord[];
    await store.setJSON("notices", notices);
  }

  if (Array.isArray(body.students) && body.students.length > 0) {
    const byEmail = new Map<string, StudentRecord>();
    for (const s of students) byEmail.set(s.e.toLowerCase(), s);
    for (const raw of body.students as StudentRecord[]) {
      if (raw && raw.e && !byEmail.has(raw.e.toLowerCase())) {
        byEmail.set(raw.e.toLowerCase(), {
          ...raw,
          e: raw.e.toLowerCase(),
          ne: raw.ne !== false,
          ns: raw.ns !== false,
        });
      }
    }
    students = [...byEmail.values()];
    await store.setJSON("students", students);
  }

  const result = await dispatchUrgentAlerts({
    students,
    notices,
    daysWindow: Number(body.daysWindow ?? 3),
    noticeId: body.noticeId ? String(body.noticeId) : undefined,
    customNote: body.customNote ? String(body.customNote).trim() : undefined,
    forceResend: Boolean(body.forceResend),
  });

  return Response.json({ ok: true, ...result });
};

export const config: Config = {
  path: "/api/send-alerts",
  method: ["POST"],
};
