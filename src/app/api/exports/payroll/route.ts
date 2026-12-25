import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getCurrentMonthKey, isValidMonthKey } from "@/lib/attendance-report";
import { getPayrollReport } from "@/lib/analytics";
import { isFeatureEnabled } from "@/lib/feature-flags";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function GET(request: NextRequest) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const enabled = await isFeatureEnabled(auth.user.orgId, "payroll_export");
  if (!enabled) {
    return NextResponse.json(
      { error: "Payroll exports are disabled by feature flag for this workspace." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const requestedMonth = searchParams.get("month");
  const month = isValidMonthKey(requestedMonth)
    ? requestedMonth
    : getCurrentMonthKey();
  const format = searchParams.get("format") === "json" ? "json" : "csv";

  const report = await getPayrollReport(auth.user.orgId, month);

  if (format === "json") {
    return NextResponse.json(report);
  }

  const headers = [
    "Employee ID",
    "Name",
    "Email",
    "Department",
    "Role",
    "Scheduled Workdays",
    "Days Present",
    "Absent Days",
    "Attendance Rate (%)",
    "Total Hours",
    "Regular Hours",
    "Overtime Hours",
    "Avg Check-In",
    "GPS Checks",
    "QR Kiosk Checks",
    "Simulated Checks",
    "Open Sessions",
  ];

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...report.rows.map((r) =>
      [
        r.employeeId,
        r.name,
        r.email,
        r.department,
        r.role,
        r.scheduledDays,
        r.daysPresent,
        r.absentDays,
        r.attendanceRate,
        r.totalHours,
        r.regularHours,
        r.overtimeHours,
        r.avgCheckIn,
        r.gpsChecks,
        r.qrKioskChecks,
        r.simulatedChecks,
        r.openSessions,
      ]
        .map(escapeCsvCell)
        .join(",")
    ),
  ];

  const safeSlug = report.orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "presently";

  return new NextResponse(`\uFEFF${lines.join("\r\n")}`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeSlug}-payroll-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
