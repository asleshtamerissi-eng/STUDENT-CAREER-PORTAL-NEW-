import type { Config } from "@netlify/functions";
import { dispatchUrgentAlerts, readPortalArray, type NoticeRecord, type StudentRecord } from "./lib/notify.mts";

export default async (req: Request) => {
  try {
    await req.json();
  } catch {
    // Scheduled invocation payload is optional when invoked manually
  }

  const [students, notices] = await Promise.all([
    readPortalArray<StudentRecord>("students"),
    readPortalArray<NoticeRecord>("notices"),
  ]);

  if (!students.length || !notices.length) {
    console.log("Daily alerts skipped: no synced students or notices yet.");
    return;
  }

  const result = await dispatchUrgentAlerts({
    students,
    notices,
    daysWindow: 3,
    forceResend: false,
  });

  console.log("Daily alerts summary:", JSON.stringify({
    urgentCount: result.urgentCount,
    emailsSent: result.emailsSent,
    smsSent: result.smsSent,
    failed: result.failed,
    skipped: result.skipped,
  }));
};

export const config: Config = {
  schedule: "30 2 * * *", // 8:00 AM IST (02:30 UTC) daily
};
