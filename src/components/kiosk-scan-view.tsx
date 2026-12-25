"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  QrCode,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/lib/queries";
import type { CheckType } from "@/lib/types";

export function KioskScanView() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const token = searchParams.get("token") ?? "";
  const [submitting, setSubmitting] = useState<CheckType | null>(null);
  const inFlightRef = useRef(false);
  const [result, setResult] = useState<{
    kind: "success" | "error";
    title: string;
    message: string;
    officeName?: string;
    action?: CheckType;
  } | null>(null);

  const handleCheck = async (type: CheckType) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(type);
    setResult(null);
    try {
      const res = await fetch("/api/kiosk/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, type }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        officeName?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Unable to verify QR check-in.");
      }
      setResult({
        kind: "success",
        title: type === "check_in" ? "Checked in successfully" : "Checked out successfully",
        message: `Verified via rotating QR code at ${json.officeName}.`,
        officeName: json.officeName,
        action: type,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.activeSession }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
        queryClient.invalidateQueries({ queryKey: queryKeys.recentActivity }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
        queryClient.invalidateQueries({ queryKey: queryKeys.weeklyHours }),
        queryClient.invalidateQueries({ queryKey: queryKeys.passRate }),
        queryClient.invalidateQueries({ queryKey: queryKeys.officeStats }),
        queryClient.invalidateQueries({ queryKey: ["analytics"] }),
      ]);
    } catch (err) {
      setResult({
        kind: "error",
        title: "Verification failed",
        message:
          err instanceof Error
            ? err.message
            : "This QR code may have expired. Please scan the live code again.",
      });
    } finally {
      inFlightRef.current = false;
      setSubmitting(null);
    }
  };

  if (!token) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-sm w-full border border-border bg-card p-6 flex flex-col gap-4 text-center">
          <QrCode className="size-8 mx-auto text-muted-foreground" />
          <div>
            <h2 className="text-base font-semibold">No QR token detected</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Scan the live rotating QR code displayed on your reception kiosk
              screen using your phone camera.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center border border-border text-sm font-medium hover:bg-muted"
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div className="max-w-sm w-full border border-border bg-card p-6 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <div className="size-10 bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
            <QrCode className="size-5 text-primary" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Reception QR Check-in
            </h2>
            <p className="text-xs text-muted-foreground">
              Confirm your attendance action below
            </p>
          </div>
        </div>

        {result && (
          <div
            className={`p-3.5 border text-xs flex items-start gap-2.5 ${
              result.kind === "success"
                ? "bg-primary/5 border-primary/30 text-foreground"
                : "bg-destructive/5 border-destructive/30 text-destructive"
            }`}
          >
            {result.kind === "success" ? (
              <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{result.title}</p>
              <p className="mt-0.5 text-muted-foreground">{result.message}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5">
          {result?.kind === "success" ? (
            <Link
              href="/"
              className="inline-flex h-11 items-center justify-center bg-foreground text-background text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Go to Dashboard
            </Link>
          ) : (
            <>
              <Button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleCheck("check_in")}
                className="h-11 justify-center gap-2"
              >
                {submitting === "check_in" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <LogIn className="size-4" />
                )}
                Check in now
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={submitting !== null}
                onClick={() => void handleCheck("check_out")}
                className="h-11 justify-center gap-2"
              >
                {submitting === "check_out" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <LogOut className="size-4" />
                )}
                Check out now
              </Button>
            </>
          )}
        </div>

        <Link
          href="/"
          className="text-center text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
        >
          Back to check-in desk
        </Link>
      </div>
    </div>
  );
}
