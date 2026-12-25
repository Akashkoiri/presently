import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { KioskDisplay } from "@/components/kiosk-display";

async function KioskContent({
  params,
  searchParams,
}: {
  params: Promise<{ officeId: string }>;
  searchParams: Promise<{ key?: string }>;
}) {
  const { officeId } = await params;
  const { key } = await searchParams;
  return <KioskDisplay officeId={officeId} accessKey={key} />;
}

export default function KioskPage({
  params,
  searchParams,
}: {
  params: Promise<{ officeId: string }>;
  searchParams: Promise<{ key?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <KioskContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
