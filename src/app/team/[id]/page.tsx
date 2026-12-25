import { Suspense } from "react";
import { TeamMemberDetailView } from "@/components/team-member-detail-view";

export const instant = false;

export default async function TeamMemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense>
      <TeamMemberDetailView memberId={id} />
    </Suspense>
  );
}
