import type { AttendanceRecord } from "@/lib/types";

export interface TeamMonthlyStat {
  daysPresent: number;
  totalMs: number;
  checkIns: number;
  checkOuts: number;
}

export interface DailyAttendanceSummary {
  dateKey: string;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  totalMs: number;
  recordCount: number;
  records: AttendanceRecord[];
  offices: string[];
  hasOpenSession: boolean;
}

export interface MonthlyAttendanceSummary {
  month: string; // YYYY-MM
  daysPresent: number;
  totalMs: number;
  totalChecks: number;
  checkIns: number;
  checkOutCount: number;
}

export interface PeriodSummary {
  daysPresent: number;
  totalMs: number;
  totalChecks: number;
  checkIns: number;
  checkOuts: number;
  averageCheckInMinutes: number | null;
}

export interface CalendarCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthKey(value: string | null | undefined): value is string {
  return typeof value === "string" && MONTH_KEY_RE.test(value);
}

export function getLocalDateKey(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDateKeyInTimeZone(
  isoOrDate: string | Date,
  timeZone?: string | null
): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (!timeZone) return getLocalDateKey(d);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (y && m && day) return `${y}-${m}-${day}`;
  } catch {
    // Fallback to local date key if timezone is invalid
  }
  return getLocalDateKey(d);
}

export function getMinutesOfDayInTimeZone(
  isoOrDate: string | Date,
  timeZone?: string | null
): number {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (!timeZone) return d.getHours() * 60 + d.getMinutes();
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    if (Number.isFinite(h) && Number.isFinite(m)) return h * 60 + m;
  } catch {
    // Fallback below
  }
  return d.getHours() * 60 + d.getMinutes();
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getMonthKeyFromDateKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const [yearStr, monthStr] = monthKey.split("-");
  return {
    year: Number(yearStr),
    monthIndex: Number(monthStr) - 1,
  };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const d = new Date(year, monthIndex + delta, 1);
  return getCurrentMonthKey(d);
}

export function formatMonthLabel(monthKey: string): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return new Date(year, monthIndex, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export function formatShortMonthLabel(monthKey: string): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return new Date(year, monthIndex, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatMinutesAsClock(totalMinutes: number | null): string {
  if (totalMinutes === null || !Number.isFinite(totalMinutes)) return "—";
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function getWorkingDaysInMonth(
  monthKey: string,
  upToToday = false
): number {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const today = new Date();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() === monthIndex;
  const lastDay =
    upToToday && isCurrentMonth ? Math.min(daysInMonth, today.getDate()) : daysInMonth;

  let workingDays = 0;
  for (let day = 1; day <= lastDay; day++) {
    const dow = new Date(year, monthIndex, day).getDay();
    if (dow !== 0 && dow !== 6) {
      workingDays++;
    }
  }
  return workingDays;
}

export function computeDailySummaries(
  records: AttendanceRecord[],
  nowMs: number = Date.now()
): Map<string, DailyAttendanceSummary> {
  const byDate = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const key = getLocalDateKey(r.timestamp);
    const list = byDate.get(key);
    if (list) {
      list.push(r);
    } else {
      byDate.set(key, [r]);
    }
  }

  const todayKey = getLocalDateKey(new Date(nowMs));
  const result = new Map<string, DailyAttendanceSummary>();

  for (const [dateKey, dayRecords] of byDate.entries()) {
    const asc = [...dayRecords].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    let totalMs = 0;
    let openInMs: number | null = null;
    let firstCheckIn: string | null = null;
    let lastCheckOut: string | null = null;
    const officeSet = new Set<string>();

    for (const r of asc) {
      const t = new Date(r.timestamp).getTime();
      if (r.officeName) officeSet.add(r.officeName);
      if (r.type === "check_in") {
        if (!firstCheckIn) firstCheckIn = r.timestamp;
        openInMs = t;
      } else if (r.type === "check_out") {
        lastCheckOut = r.timestamp;
        if (openInMs !== null) {
          totalMs += Math.max(0, t - openInMs);
          openInMs = null;
        }
      }
    }

    const hasOpenSession = openInMs !== null && dateKey === todayKey;
    if (hasOpenSession && openInMs !== null) {
      totalMs += Math.max(0, nowMs - openInMs);
    }

    result.set(dateKey, {
      dateKey,
      firstCheckIn,
      lastCheckOut,
      totalMs,
      recordCount: asc.length,
      records: [...asc].reverse(),
      offices: Array.from(officeSet),
      hasOpenSession,
    });
  }

  return result;
}

export function computePeriodSummary(
  records: AttendanceRecord[],
  nowMs: number = Date.now()
): PeriodSummary {
  const daily = computeDailySummaries(records, nowMs);
  let totalMs = 0;
  let checkIns = 0;
  let checkOuts = 0;
  let checkInMinutesSum = 0;
  let checkInDaysCount = 0;

  for (const r of records) {
    if (r.type === "check_in") checkIns++;
    else if (r.type === "check_out") checkOuts++;
  }

  for (const summary of daily.values()) {
    totalMs += summary.totalMs;
    if (summary.firstCheckIn) {
      const d = new Date(summary.firstCheckIn);
      checkInMinutesSum += d.getHours() * 60 + d.getMinutes();
      checkInDaysCount++;
    }
  }

  return {
    daysPresent: daily.size,
    totalMs,
    totalChecks: records.length,
    checkIns,
    checkOuts,
    averageCheckInMinutes:
      checkInDaysCount > 0 ? checkInMinutesSum / checkInDaysCount : null,
  };
}

export function computeMonthlyBreakdown(
  records: AttendanceRecord[],
  nowMs: number = Date.now()
): MonthlyAttendanceSummary[] {
  const daily = computeDailySummaries(records, nowMs);
  const byMonth = new Map<
    string,
    { daysPresent: number; totalMs: number; totalChecks: number; checkIns: number; checkOutCount: number }
  >();

  for (const [dateKey, day] of daily.entries()) {
    const month = getMonthKeyFromDateKey(dateKey);
    const entry = byMonth.get(month) ?? {
      daysPresent: 0,
      totalMs: 0,
      totalChecks: 0,
      checkIns: 0,
      checkOutCount: 0,
    };
    entry.daysPresent += 1;
    entry.totalMs += day.totalMs;
    entry.totalChecks += day.recordCount;
    for (const r of day.records) {
      if (r.type === "check_in") entry.checkIns += 1;
      else if (r.type === "check_out") entry.checkOutCount += 1;
    }
    byMonth.set(month, entry);
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, data]) => ({
      month,
      ...data,
    }));
}

export function buildCalendarCells(monthKey: string): CalendarCell[] {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const firstDay = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const todayKey = getLocalDateKey(new Date());

  // Monday-based offset: Mon=0, Tue=1, ..., Sun=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const cells: CalendarCell[] = [];

  for (let i = startOffset - 1; i >= 0; i--) {
    const d = new Date(year, monthIndex, -i);
    const dow = d.getDay();
    const dateKey = getLocalDateKey(d);
    cells.push({
      dateKey,
      day: d.getDate(),
      inMonth: false,
      isWeekend: dow === 0 || dow === 6,
      isToday: dateKey === todayKey,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, monthIndex, day);
    const dow = d.getDay();
    const dateKey = getLocalDateKey(d);
    cells.push({
      dateKey,
      day,
      inMonth: true,
      isWeekend: dow === 0 || dow === 6,
      isToday: dateKey === todayKey,
    });
  }

  const remainder = cells.length % 7;
  if (remainder !== 0) {
    const trailing = 7 - remainder;
    for (let day = 1; day <= trailing; day++) {
      const d = new Date(year, monthIndex + 1, day);
      const dow = d.getDay();
      const dateKey = getLocalDateKey(d);
      cells.push({
        dateKey,
        day,
        inMonth: false,
        isWeekend: dow === 0 || dow === 6,
        isToday: dateKey === todayKey,
      });
    }
  }

  return cells;
}
