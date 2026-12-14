import type { Config } from "@netlify/functions";
import {
  getPortalStore,
  getProviderStatus,
  readPortalArray,
  verifyAdminCredentials,
  type DeliveryLogEntry,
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

  const action = String(body.action || "");
  const store = getPortalStore();

  if (action === "register-student") {
    const s = body.student as StudentRecord | undefined;
    if (!s || !s.id || !s.e || !s.h) {
      return Response.json({ error: "Missing student fields" }, { status: 400 });
    }
    const email = String(s.e).trim().toLowerCase();
    const students = await readPortalArray<StudentRecord>("students");
    const existingIdx = students.findIndex((x) => x.e.toLowerCase() === email);
    if (existingIdx >= 0 && students[existingIdx].h !== s.h) {
      return Response.json({ error: "Email already registered" }, { status: 409 });
    }
    const clean: StudentRecord = {
      id: String(s.id),
      n: String(s.n || ""),
      e: email,
      p: String(s.p || ""),
      c: String(s.c || ""),
      y: String(s.y || ""),
      s: String(s.s || ""),
      i: Array.isArray(s.i) ? s.i.map(String) : [],
      h: String(s.h),
      ne: s.ne !== false,
      ns: s.ns !== false,
    };
    if (existingIdx >= 0) students[existingIdx] = clean;
    else students.push(clean);
    await store.setJSON("students", students);
    return Response.json({ ok: true, count: students.length });
  }

  if (action === "update-prefs") {
    const email = String(body.email || "").trim().toLowerCase();
    const hash = String(body.h || "");
    if (!email || !hash) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const students = await readPortalArray<StudentRecord>("students");
    const idx = students.findIndex((x) => x.e.toLowerCase() === email && x.h === hash);
    if (idx < 0) {
      return Response.json({ error: "Student not found or unauthorized" }, { status: 404 });
    }
    students[idx] = {
      ...students[idx],
      p: typeof body.p === "string" ? body.p.trim() : students[idx].p,
      ne: typeof body.ne === "boolean" ? body.ne : students[idx].ne,
      ns: typeof body.ns === "boolean" ? body.ns : students[idx].ns,
      i: Array.isArray(body.i) ? body.i.map(String) : students[idx].i,
    };
    await store.setJSON("students", students);
    return Response.json({ ok: true });
  }

  if (action === "sync-notices" || action === "get-admin-state") {
    if (!verifyAdminCredentials(String(body.adminEmail || ""), String(body.adminPassword || ""))) {
      return Response.json({ error: "Invalid admin credentials" }, { status: 401 });
    }
    if (action === "sync-notices" && Array.isArray(body.notices)) {
      await store.setJSON("notices", body.notices as NoticeRecord[]);
    }
    const [students, notices, logs] = await Promise.all([
      readPortalArray<StudentRecord>("students"),
      readPortalArray<NoticeRecord>("notices"),
      readPortalArray<DeliveryLogEntry>("delivery_logs"),
    ]);
    return Response.json({
      ok: true,
      students: students.map(({ h: _omit, ...rest }) => rest),
      notices,
      logs: logs.slice(0, 20),
      providers: getProviderStatus(),
    });
  }

  return Response.json({ error: "Unknown action" }, { status: 400 });
};

export const config: Config = {
  path: "/api/portal-sync",
  method: ["POST"],
};
