import { query } from "@/lib/db";
import { getOrganizationById } from "@/lib/orgs";
import {
  formatMinutesAsClock,
  getDateKeyInTimeZone,
  getMinutesOfDayInTimeZone,
  parseMonthKey,
} from "@/lib/attendance-report";
import type { AttendanceSource, CheckType } from "@/lib/types";

export interface PayrollRow {
  employeeId: string;
  name: string;
  email: string;
  department: string;
  role: string;
  scheduledDays: number;
  daysPresent: number;
  absentDays: number;
  attendanceRate: number;
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  avgCheckIn: string;
  gpsChecks: number;
  qrKioskChecks: number;
  simulatedChecks: number;
  openSessions: number;
}

export interface PayrollReport {
  month: string;
  orgName: string;
  workdayHours: number;
  scheduledWorkingDays: number;
  workdays: number[];
  rows: PayrollRow[];
}

function countScheduledWorkdays(
  monthKey: string,
  workdays: number[],
  upToDateKey?: string
): number {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const allowed = new Set(workdays);
  let lastDay = daysInMonth;
  if (upToDateKey && upToDateKey.slice(0, 7) === monthKey) {
    lastDay = Math.min(daysInMonth, Number(upToDateKey.slice(8, 10)));
  }
  let count = 0;
  for (let day = 1; day <= lastDay; day++) {
    const dow = new Date(year, monthIndex, day).getDay();
    if (allowed.has(dow)) count++;
  }
  return count;
}

export async function getPayrollReport(
  orgId: string,
  monthKey: string
): Promise<PayrollReport> {
  const org = await getOrganizationById(orgId);
  const timeZone = org?.timezone ?? "UTC";
  const workdays = org?.workdays ?? [1, 2, 3, 4, 5];
  const workdayHours = org?.workdayHours ?? 8;
  const todayKey = getDateKeyInTimeZone(new Date(), timeZone);
  const scheduledWorkingDays = countScheduledWorkdays(monthKey, workdays, todayKey);

  const { year, monthIndex } = parseMonthKey(monthKey);
  const start = new Date(Date.UTC(year, monthIndex, 1) - 86_400_000);
  const end = new Date(Date.UTC(year, monthIndex + 1, 1) + 86_400_000);

  const [membersRes, recordsRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      email: string;
      department: string;
      role: string;
    }>(
      `select id, name, email, department, role
       from public.team_members
       where org_id = $1
       order by name asc`,
      [orgId]
    ),
    query<{
      employee_id: string;
      type: CheckType;
      timestamp: Date | string;
      source: AttendanceSource;
    }>(
      `select employee_id, type, "timestamp", source
       from public.attendance_records
       where org_id = $1
         and status = 'verified'
         and "timestamp" >= $2
         and "timestamp" < $3
       order by "timestamp" asc`,
      [orgId, start.toISOString(), end.toISOString()]
    ),
  ]);

  const byEmployee = new Map<
    string,
    Array<{ type: CheckType; d: Date; dateKey: string; source: AttendanceSource }>
  >();

  for (const r of recordsRes.rows) {
    const d = r.timestamp instanceof Date ? r.timestamp : new Date(r.timestamp);
    const dateKey = getDateKeyInTimeZone(d, timeZone);
    if (dateKey.slice(0, 7) !== monthKey) continue;
    const list = byEmployee.get(r.employee_id);
    const item = { type: r.type, d, dateKey, source: r.source };
    if (list) list.push(item);
    else byEmployee.set(r.employee_id, [item]);
  }

  const nowMs = Date.now();
  const workdayMs = workdayHours * 3_600_000;

  const rows: PayrollRow[] = membersRes.rows.map((m) => {
    const recs = byEmployee.get(m.id) ?? [];
    const byDate = new Map<string, typeof recs>();
    let gpsChecks = 0;
    let qrKioskChecks = 0;
    let simulatedChecks = 0;

    for (const r of recs) {
      if (r.source === "qr_kiosk") qrKioskChecks++;
      else if (r.source === "simulated") simulatedChecks++;
      else gpsChecks++;

      const list = byDate.get(r.dateKey);
      if (list) list.push(r);
      else byDate.set(r.dateKey, [r]);
    }

    let totalMs = 0;
    let overtimeMs = 0;
    let checkInMinSum = 0;
    let checkInDays = 0;
    let openSessions = 0;

    for (const [dateKey, dayRecs] of byDate.entries()) {
      let openInMs: number | null = null;
      let firstIn: Date | null = null;
      let dayMs = 0;

      for (const r of dayRecs) {
        if (r.type === "check_in") {
          if (!firstIn) firstIn = r.d;
          openInMs = r.d.getTime();
        } else if (r.type === "check_out" && openInMs !== null) {
          dayMs += Math.max(0, r.d.getTime() - openInMs);
          openInMs = null;
        }
      }

      if (openInMs !== null) {
        openSessions++;
        if (dateKey === todayKey) {
          dayMs += Math.max(0, nowMs - openInMs);
        }
      }

      if (firstIn) {
        checkInMinSum += getMinutesOfDayInTimeZone(firstIn, timeZone);
        checkInDays++;
      }

      totalMs += dayMs;
      if (dayMs > workdayMs) {
        overtimeMs += dayMs - workdayMs;
      }
    }

    const daysPresent = byDate.size;
    const absentDays = Math.max(0, scheduledWorkingDays - daysPresent);
    const totalHours = Number((totalMs / 3_600_000).toFixed(2));
    const overtimeHours = Number((overtimeMs / 3_600_000).toFixed(2));
    const regularHours = Number(Math.max(0, totalHours - overtimeHours).toFixed(2));
    const attendanceRate =
      scheduledWorkingDays > 0
        ? Math.min(100, Math.round((daysPresent / scheduledWorkingDays) * 100))
        : 0;

    return {
      employeeId: m.id,
      name: m.name,
      email: m.email,
      department: m.department,
      role: m.role,
      scheduledDays: scheduledWorkingDays,
      daysPresent,
      absentDays,
      attendanceRate,
      totalHours,
      regularHours,
      overtimeHours,
      avgCheckIn:
        checkInDays > 0 ? formatMinutesAsClock(checkInMinSum / checkInDays) : "—",
      gpsChecks,
      qrKioskChecks,
      simulatedChecks,
      openSessions,
    };
  });

  return {
    month: monthKey,
    orgName: org?.name ?? "Organization",
    workdayHours,
    scheduledWorkingDays,
    workdays,
    rows,
  };
}

export interface AnalyticsInsight {
  id: string;
  severity: "info" | "warning" | "positive";
  title: string;
  description: string;
  metric?: string;
}

export interface OrgAnalyticsResponse {
  rangeDays: number;
  orgName: string;
  summary: {
    totalMembers: number;
    activeNow: number;
    avgDailyAttendancePct: number;
    totalHours: number;
    overtimeHours: number;
    peakDayLabel: string;
    peakDayCount: number;
    avgCheckInTime: string;
    sourceSplit: {
      gps: number;
      qrKiosk: number;
      simulated: number;
    };
  };
  dailyTrend: Array<{
    dateKey: string;
    label: string;
    presentCount: number;
    totalHours: number;
    checkIns: number;
    gpsChecks: number;
    qrChecks: number;
  }>;
  weekdayOccupancy: Array<{
    day: string;
    dow: number;
    avgPresent: number;
    occupancyPct: number;
    isWorkday: boolean;
  }>;
  officeUtilization: Array<{
    officeId: string;
    officeName: string;
    totalChecks: number;
    uniqueEmployees: number;
    activeNow: number;
    avgDistanceMeters: number;
    radiusMeters: number;
  }>;
  departmentBreakdown: Array<{
    department: string;
    headcount: number;
    totalHours: number;
    overtimeHours: number;
    avgAttendancePct: number;
  }>;
  insights: AnalyticsInsight[];
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export async function getOrgAnalytics(
  orgId: string,
  rangeDays: number = 30
): Promise<OrgAnalyticsResponse> {
  const safeRange = [7, 14, 30].includes(rangeDays) ? rangeDays : 30;
  const org = await getOrganizationById(orgId);
  const timeZone = org?.timezone ?? "UTC";
  const workdays = org?.workdays ?? [1, 2, 3, 4, 5];
  const workdaySet = new Set(workdays);
  const workdayMs = (org?.workdayHours ?? 8) * 3_600_000;

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - safeRange);
  startDate.setHours(0, 0, 0, 0);

  const [membersRes, officesRes, recordsRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      department: string;
      current_status: string;
    }>(
      `select id, name, department, current_status
       from public.team_members
       where org_id = $1`,
      [orgId]
    ),
    query<{
      id: string;
      name: string;
      radius_meters: number;
    }>(
      `select id, name, radius_meters
       from public.geofence_offices
       where org_id = $1
       order by is_default desc, created_at asc`,
      [orgId]
    ),
    query<{
      employee_id: string;
      office_id: string | null;
      office_name: string;
      type: CheckType;
      timestamp: Date | string;
      distance_meters: number;
      source: AttendanceSource;
    }>(
      `select employee_id, office_id, office_name, type, "timestamp", distance_meters, source
       from public.attendance_records
       where org_id = $1
         and status = 'verified'
         and "timestamp" >= $2
       order by "timestamp" asc`,
      [orgId, startDate.toISOString()]
    ),
  ]);

  const members = membersRes.rows;
  const totalMembers = members.length;
  const activeNow = members.filter((m) => m.current_status === "in_office").length;
  const memberDeptMap = new Map(members.map((m) => [m.id, m.department || "General"]));

  const dailyBuckets = new Map<
    string,
    {
      presentEmployees: Set<string>;
      checkIns: number;
      gpsChecks: number;
      qrChecks: number;
      simulatedChecks: number;
      totalMs: number;
      overtimeMs: number;
      byEmployee: Map<string, Array<{ type: CheckType; ms: number }>>;
    }
  >();

  // Initialize every day in range so charts have no gaps
  const orderedDates: string[] = [];
  for (let i = safeRange - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const key = getDateKeyInTimeZone(d, timeZone);
    if (!dailyBuckets.has(key)) {
      orderedDates.push(key);
      dailyBuckets.set(key, {
        presentEmployees: new Set(),
        checkIns: 0,
        gpsChecks: 0,
        qrChecks: 0,
        simulatedChecks: 0,
        totalMs: 0,
        overtimeMs: 0,
        byEmployee: new Map(),
      });
    }
  }

  let gpsTotal = 0;
  let qrTotal = 0;
  let simTotal = 0;
  let checkInMinSum = 0;
  let checkInCount = 0;
  const firstCheckInSeen = new Set<string>();

  const officeAgg = new Map<
    string,
    {
      officeName: string;
      totalChecks: number;
      uniqueEmployees: Set<string>;
      distanceSum: number;
      radiusMeters: number;
    }
  >();
  for (const o of officesRes.rows) {
    officeAgg.set(o.id, {
      officeName: o.name,
      totalChecks: 0,
      uniqueEmployees: new Set(),
      distanceSum: 0,
      radiusMeters: o.radius_meters,
    });
  }

  for (const r of recordsRes.rows) {
    const d = r.timestamp instanceof Date ? r.timestamp : new Date(r.timestamp);
    const dateKey = getDateKeyInTimeZone(d, timeZone);
    const bucket = dailyBuckets.get(dateKey);
    if (!bucket) continue;

    if (r.source === "qr_kiosk") qrTotal++;
    else if (r.source === "simulated") simTotal++;
    else gpsTotal++;

    if (r.type === "check_in") {
      const firstKey = `${dateKey}:${r.employee_id}`;
      if (!firstCheckInSeen.has(firstKey)) {
        firstCheckInSeen.add(firstKey);
        checkInMinSum += getMinutesOfDayInTimeZone(d, timeZone);
        checkInCount++;
      }
    }

    if (r.office_id && officeAgg.has(r.office_id)) {
      const oa = officeAgg.get(r.office_id)!;
      oa.totalChecks++;
      oa.uniqueEmployees.add(r.employee_id);
      oa.distanceSum += Number(r.distance_meters ?? 0);
    }

    bucket.presentEmployees.add(r.employee_id);
    if (r.type === "check_in") bucket.checkIns++;
    if (r.source === "qr_kiosk") bucket.qrChecks++;
    else if (r.source === "simulated") bucket.simulatedChecks++;
    else bucket.gpsChecks++;

    const list = bucket.byEmployee.get(r.employee_id);
    const item = { type: r.type, ms: d.getTime() };
    if (list) list.push(item);
    else bucket.byEmployee.set(r.employee_id, [item]);
  }

  const todayKey = getDateKeyInTimeZone(new Date(), timeZone);
  const nowMs = Date.now();

  let grandTotalMs = 0;
  let grandOvertimeMs = 0;
  let peakDayLabel = "—";
  let peakDayCount = 0;

  const weekdayTotals = new Map<number, { presentSum: number; dayCount: number }>();
  for (let dow = 0; dow < 7; dow++) weekdayTotals.set(dow, { presentSum: 0, dayCount: 0 });

  const deptHours = new Map<string, { totalMs: number; overtimeMs: number; presentDays: number }>();
  for (const m of members) {
    const dept = m.department || "General";
    if (!deptHours.has(dept)) deptHours.set(dept, { totalMs: 0, overtimeMs: 0, presentDays: 0 });
  }

  const dailyTrend = orderedDates.map((dateKey) => {
    const bucket = dailyBuckets.get(dateKey)!;
    const d = new Date(`${dateKey}T00:00:00`);
    const dow = d.getDay();

    for (const [empId, recs] of bucket.byEmployee.entries()) {
      let openInMs: number | null = null;
      let empDayMs = 0;
      for (const r of recs) {
        if (r.type === "check_in") openInMs = r.ms;
        else if (r.type === "check_out" && openInMs !== null) {
          empDayMs += Math.max(0, r.ms - openInMs);
          openInMs = null;
        }
      }
      if (openInMs !== null && dateKey === todayKey) {
        empDayMs += Math.max(0, nowMs - openInMs);
      }

      const empOt = empDayMs > workdayMs ? empDayMs - workdayMs : 0;
      bucket.totalMs += empDayMs;
      bucket.overtimeMs += empOt;

      const dept = memberDeptMap.get(empId) ?? "General";
      const dh = deptHours.get(dept) ?? { totalMs: 0, overtimeMs: 0, presentDays: 0 };
      dh.totalMs += empDayMs;
      dh.overtimeMs += empOt;
      dh.presentDays += 1;
      deptHours.set(dept, dh);
    }

    grandTotalMs += bucket.totalMs;
    grandOvertimeMs += bucket.overtimeMs;

    const presentCount = bucket.presentEmployees.size;
    const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    if (presentCount > peakDayCount) {
      peakDayCount = presentCount;
      peakDayLabel = `${WEEKDAY_LABELS[dow]}, ${label}`;
    }

    const wt = weekdayTotals.get(dow)!;
    wt.presentSum += presentCount;
    wt.dayCount += 1;

    return {
      dateKey,
      label,
      presentCount,
      totalHours: Number((bucket.totalMs / 3_600_000).toFixed(1)),
      checkIns: bucket.checkIns,
      gpsChecks: bucket.gpsChecks,
      qrChecks: bucket.qrChecks,
    };
  });

  const workdayTrend = dailyTrend.filter((day) => {
    const dow = new Date(`${day.dateKey}T00:00:00`).getDay();
    return workdaySet.has(dow);
  });

  const avgDailyPresent =
    workdayTrend.length > 0
      ? workdayTrend.reduce((acc, d) => acc + d.presentCount, 0) / workdayTrend.length
      : 0;
  const avgDailyAttendancePct =
    totalMembers > 0 ? Math.min(100, Math.round((avgDailyPresent / totalMembers) * 100)) : 0;

  const weekdayOccupancy = [1, 2, 3, 4, 5, 6, 0].map((dow) => {
    const wt = weekdayTotals.get(dow)!;
    const avgPresent = wt.dayCount > 0 ? Number((wt.presentSum / wt.dayCount).toFixed(1)) : 0;
    const occupancyPct =
      totalMembers > 0 ? Math.min(100, Math.round((avgPresent / totalMembers) * 100)) : 0;
    return {
      day: WEEKDAY_LABELS[dow],
      dow,
      avgPresent,
      occupancyPct,
      isWorkday: workdaySet.has(dow),
    };
  });

  const activeByOfficeRes = await query<{ last_office_name: string | null; count: string }>(
    `select last_office_name, count(*)::text as count
     from public.team_members
     where org_id = $1 and current_status = 'in_office'
     group by last_office_name`,
    [orgId]
  );
  const activeOfficeNameMap = new Map(
    activeByOfficeRes.rows.map((r) => [r.last_office_name ?? "", Number(r.count)])
  );

  const officeUtilization = Array.from(officeAgg.entries()).map(([officeId, o]) => ({
    officeId,
    officeName: o.officeName,
    totalChecks: o.totalChecks,
    uniqueEmployees: o.uniqueEmployees.size,
    activeNow: activeOfficeNameMap.get(o.officeName) ?? 0,
    avgDistanceMeters:
      o.totalChecks > 0 ? Math.round(o.distanceSum / o.totalChecks) : 0,
    radiusMeters: o.radiusMeters,
  }));

  const deptHeadcount = new Map<string, number>();
  for (const m of members) {
    const dept = m.department || "General";
    deptHeadcount.set(dept, (deptHeadcount.get(dept) ?? 0) + 1);
  }
  const scheduledDaysInRange = workdayTrend.length || 1;
  const departmentBreakdown = Array.from(deptHeadcount.entries()).map(
    ([department, headcount]) => {
      const dh = deptHours.get(department) ?? { totalMs: 0, overtimeMs: 0, presentDays: 0 };
      const maxPresentDays = headcount * scheduledDaysInRange;
      return {
        department,
        headcount,
        totalHours: Number((dh.totalMs / 3_600_000).toFixed(1)),
        overtimeHours: Number((dh.overtimeMs / 3_600_000).toFixed(1)),
        avgAttendancePct:
          maxPresentDays > 0
            ? Math.min(100, Math.round((dh.presentDays / maxPresentDays) * 100))
            : 0,
      };
    }
  );

  // Actionable insights
  const insights: AnalyticsInsight[] = [];
  const workdayOcc = weekdayOccupancy.filter((w) => w.isWorkday);
  if (workdayOcc.length > 0) {
    const highest = [...workdayOcc].sort((a, b) => b.occupancyPct - a.occupancyPct)[0];
    const lowest = [...workdayOcc].sort((a, b) => a.occupancyPct - b.occupancyPct)[0];
    if (highest.avgPresent > 0) {
      insights.push({
        id: "peak-day",
        severity: "positive",
        title: `Peak office day is ${highest.day}`,
        description: `Schedule all-hands, onboarding, and desk-capacity planning around ${highest.day} when average occupancy hits ${highest.occupancyPct}%.`,
        metric: `${highest.occupancyPct}%`,
      });
    }
    if (lowest.day !== highest.day && lowest.occupancyPct < 50) {
      insights.push({
        id: "low-day",
        severity: "info",
        title: `Low utilization on ${lowest.day}`,
        description: `Average occupancy drops to ${lowest.occupancyPct}% on ${lowest.day}. Consider consolidating open seating or adjusting HVAC/energy schedules.`,
        metric: `${lowest.occupancyPct}%`,
      });
    }
  }

  const totalOvertimeHours = Number((grandOvertimeMs / 3_600_000).toFixed(1));
  if (totalOvertimeHours > 0) {
    insights.push({
      id: "overtime-alert",
      severity: "warning",
      title: "Overtime detected in period",
      description: `${totalOvertimeHours}h logged beyond the ${org?.workdayHours ?? 8}h daily baseline. Review workload distribution before payroll close.`,
      metric: `${totalOvertimeHours}h`,
    });
  }

  if (simTotal > 0 && org?.allowSimulatedGps) {
    insights.push({
      id: "sim-gps",
      severity: "warning",
      title: "Simulated GPS check-ins are enabled",
      description: `${simTotal} check-ins used simulated coordinates. Disable simulated GPS in Workspace Settings before going live with production staff.`,
      metric: String(simTotal),
    });
  }

  if (qrTotal > 0) {
    const totalChecks = gpsTotal + qrTotal + simTotal;
    const qrPct = Math.round((qrTotal / (totalChecks || 1)) * 100);
    insights.push({
      id: "qr-adoption",
      severity: "positive",
      title: "Reception QR kiosk is active",
      description: `${qrPct}% of check-ins came from rotating reception QR codes, reducing indoor GPS accuracy friction.`,
      metric: `${qrPct}%`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: "baseline",
      severity: "info",
      title: "Ready for operational insights",
      description:
        "As more team members check in via GPS or the reception QR kiosk, Presently will highlight peak days, overtime patterns, and space utilization.",
    });
  }

  return {
    rangeDays: safeRange,
    orgName: org?.name ?? "Organization",
    summary: {
      totalMembers,
      activeNow,
      avgDailyAttendancePct,
      totalHours: Number((grandTotalMs / 3_600_000).toFixed(1)),
      overtimeHours: totalOvertimeHours,
      peakDayLabel,
      peakDayCount,
      avgCheckInTime:
        checkInCount > 0 ? formatMinutesAsClock(checkInMinSum / checkInCount) : "—",
      sourceSplit: {
        gps: gpsTotal,
        qrKiosk: qrTotal,
        simulated: simTotal,
      },
    },
    dailyTrend,
    weekdayOccupancy,
    officeUtilization,
    departmentBreakdown,
    insights,
  };
}
