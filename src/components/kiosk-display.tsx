"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Crosshair,
  Loader2,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface KioskPayload {
  office: {
    id: string;
    name: string;
    code: string;
    address: string;
    timezone: string;
  };
  orgName: string;
  token: string;
  scanUrl: string;
  qrDataUrl: string;
  expiresAt: string;
  windowSeconds: number;
  recentChecks: Array<{
    id: string;
    employeeName: string;
    type: "check_in" | "check_out";
    timestamp: string;
    source: string;
  }>;
}

export function KioskDisplay({
  officeId,
  accessKey,
}: {
  officeId: string;
  accessKey?: string;
}) {
  const [data, setData] = useState<KioskPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [clockText, setClockText] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const inFlightRef = useRef(false);
  const expiresAtPerfRef = useRef<number>(0);
  const retryDelayRef = useRef(2000);
  const retryTimerRef = useRef<number | null>(null);
  const loadTokenRef = useRef<() => Promise<void>>(async () => {});

  const loadToken = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const qs = accessKey ? `?key=${encodeURIComponent(accessKey)}` : "";
      const res = await fetch(`/api/kiosk/${encodeURIComponent(officeId)}/token${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as Partial<KioskPayload> & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Unable to load reception kiosk.");
      }
      const payload = json as KioskPayload;
      // Anchor countdown to monotonic performance.now() to prevent clock-skew loops
      const windowMs = Math.max(5000, (payload.windowSeconds || 30) * 1000);
      expiresAtPerfRef.current = performance.now() + windowMs;
      retryDelayRef.current = 2000;
      setSecondsLeft(Math.ceil(windowMs / 1000));
      setData(payload);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load kiosk.");
      const delay = retryDelayRef.current;
      retryDelayRef.current = Math.min(30_000, delay * 2);
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        void loadTokenRef.current();
      }, delay);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [officeId, accessKey]);

  useEffect(() => {
    loadTokenRef.current = loadToken;
  }, [loadToken]);

  useEffect(() => {
    const startTimer = window.setTimeout(() => {
      void loadToken();
    }, 0);
    return () => {
      window.clearTimeout(startTimer);
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [loadToken]);

  // Countdown + auto-rotate when the 30s HMAC window expires
  useEffect(() => {
    if (!data?.token) return;
    const tick = () => {
      const ms = expiresAtPerfRef.current - performance.now();
      const left = Math.max(0, Math.ceil(ms / 1000));
      setSecondsLeft(left);
      if (ms <= 250 && !inFlightRef.current) {
        void loadToken();
      }
    };
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [data?.token, loadToken]);

  useEffect(() => {
    const updateClock = () => {
      try {
        setClockText(
          new Date().toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
            ...(data?.office.timezone ? { timeZone: data.office.timezone } : {}),
          })
        );
      } catch {
        setClockText(
          new Date().toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          })
        );
      }
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, [data?.office.timezone]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const progressPct = data
    ? Math.max(0, Math.min(100, (secondsLeft / data.windowSeconds) * 100))
    : 0;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-6 animate-spin text-primary" />
          <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
            Initializing reception kiosk…
          </p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-md w-full border border-border bg-card p-6 flex flex-col gap-4">
          <h1 className="text-base font-semibold text-foreground">
            Reception Kiosk Unavailable
          </h1>
          <p className="text-sm text-muted-foreground">
            {error || "This office kiosk could not be loaded."}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => void loadToken()}>
              <RefreshCw className="size-3.5" />
              Retry
            </Button>
            <Link
              href="/offices"
              className="inline-flex h-8 items-center gap-1.5 px-3 border border-border text-xs font-medium hover:bg-muted"
            >
              <ArrowLeft className="size-3.5" />
              Back to offices
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col">
      {error && (
        <div
          role="alert"
          className="px-6 py-2 bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" />
            Reconnecting to server — current code may be stale ({error})
          </span>
          <Button type="button" variant="ghost" size="sm" className="h-6 text-xs" onClick={() => void loadToken()}>
            Retry now
          </Button>
        </div>
      )}
      {/* Top kiosk header */}
      <header className="min-h-16 pt-[env(safe-area-inset-top)] px-4 sm:px-6 border-b border-border bg-card flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-8 bg-foreground text-background flex items-center justify-center shrink-0">
            <Crosshair className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight truncate">
                {data.office.name}
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 bg-muted border border-border text-muted-foreground">
                {data.office.code}
              </span>
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {data.orgName} · Reception QR Kiosk
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <time className="font-mono text-sm sm:text-lg font-medium tabular-nums">
            {clockText || "--:--:--"}
          </time>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
            <span className="hidden sm:inline">
              {isFullscreen ? "Exit" : "Fullscreen"}
            </span>
          </Button>
          {!accessKey && (
            <Link
              href="/offices"
              className="inline-flex h-8 items-center gap-1.5 px-2.5 border border-border text-xs font-medium hover:bg-muted"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">Offices</span>
            </Link>
          )}
        </div>
      </header>

      {/* Main split */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_360px]">
        {/* QR Centerpiece */}
        <section className="flex flex-col items-center justify-center p-8 sm:p-12 border-b lg:border-b-0 lg:border-r border-border">
          <div className="max-w-md w-full flex flex-col items-center text-center gap-6">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.12em] text-primary">
              <QrCode className="size-3.5" />
              <span>Scan to Check In or Out</span>
            </div>

            <div className="bg-white p-5 border-2 border-foreground shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={data.qrDataUrl}
                alt={`Rotating attendance QR code for ${data.office.name}`}
                width={300}
                height={300}
                className="w-64 h-64 sm:w-72 sm:h-72 block"
              />
            </div>

            <div className="w-full max-w-xs flex flex-col gap-2">
              <div className="h-1.5 w-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-500 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <span>Anti-replay rotating token</span>
                <span className="tabular-nums font-medium text-foreground">
                  {secondsLeft}s
                </span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground max-w-sm">
              Open your phone camera and scan the live QR code. Codes refresh
              every {data.windowSeconds} seconds so screenshots cannot be reused
              remotely.
            </p>
          </div>
        </section>

        {/* Live recent kiosk check-ins */}
        <aside className="bg-card/50 p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-xs font-mono uppercase tracking-[0.1em] text-muted-foreground">
              Recent Activity
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void loadToken()}
              aria-label="Refresh QR and activity"
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </div>

          {data.recentChecks.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No check-ins recorded at this office yet.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {data.recentChecks.map((item) => (
                <li
                  key={item.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="size-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {item.employeeName}
                      </p>
                      <p className="text-[11px] font-mono uppercase text-muted-foreground">
                        {item.type === "check_in" ? "Check in" : "Check out"} ·{" "}
                        {item.source === "qr_kiosk" ? "QR" : item.source.toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <time className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                    {new Date(item.timestamp).toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-auto pt-4 border-t border-border text-[11px] text-muted-foreground">
            <p className="font-medium text-foreground">{data.office.address}</p>
            <p className="font-mono mt-1">TZ: {data.office.timezone}</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
