import { Suspense } from "react";
import { TeamView } from "@/components/team-view";

export default function TeamPage() {
  return (
    <Suspense>
      <TeamView />
    </Suspense>
  );
}
