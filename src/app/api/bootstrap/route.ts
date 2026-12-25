import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listRecords, listOffices, listTeam } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const currentUser = auth.user;
  const isPm = currentUser.appRole === "project_manager";

  const [offices, records, team] = await Promise.all([
    listOffices(currentUser.orgId),
    listRecords(currentUser.orgId, isPm ? undefined : { employeeId: currentUser.id }),
    isPm ? listTeam(currentUser.orgId) : Promise.resolve([currentUser]),
  ]);

  const userVerifiedRecords = records.filter(
    (r) => r.employeeId === currentUser.id && r.status === "verified"
  );
  const latestUserCheck = userVerifiedRecords[0] ?? null;
  const activeSession =
    latestUserCheck && latestUserCheck.type === "check_in"
      ? latestUserCheck
      : null;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayRecords = records.filter(
    (r) => new Date(r.timestamp) >= todayStart
  );

  // Weekly shift hours for current user
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);

  const userWeekVerified = userVerifiedRecords
    .filter((r) => new Date(r.timestamp) >= weekStart)
    .sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

  let weeklyMs = 0;
  let openIn: number | null = null;
  for (const r of userWeekVerified) {
    const t = new Date(r.timestamp).getTime();
    if (r.type === "check_in") {
      openIn = t;
    } else if (r.type === "check_out" && openIn !== null) {
      weeklyMs += Math.max(0, t - openIn);
      openIn = null;
    }
  }
  if (openIn !== null) {
    weeklyMs += Math.max(0, Date.now() - openIn);
  }

  const verifiedCount = records.filter((r) => r.status === "verified").length;
  const totalAttempts = records.length || 1;
  const verificationRate = Math.round((verifiedCount / totalAttempts) * 100);

  return NextResponse.json({
    currentUser,
    offices,
    activeSession,
    todayRecords,
    recentRecords: records.slice(0, 8),
    metrics: {
      inOfficeCount: team.filter((m) => m.currentStatus === "in_office").length,
      totalTeamCount: team.length,
      flaggedTodayCount: todayRecords.filter((r) => r.status !== "verified").length,
      verifiedTodayCount: todayRecords.filter((r) => r.status === "verified").length,
      weeklyMs,
      verificationRate,
      officeCount: offices.length,
    },
  });
}
