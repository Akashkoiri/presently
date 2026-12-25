import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { KioskScanView } from "@/components/kiosk-scan-view";

export default function KioskScanPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <KioskScanView />
    </Suspense>
  );
}
