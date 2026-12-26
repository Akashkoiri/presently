"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

function getOnlineServerSnapshot() {
  return true;
}

function subscribeStandalone(callback: () => void) {
  const mql = window.matchMedia?.("(display-mode: standalone)");
  mql?.addEventListener?.("change", callback);
  return () => {
    mql?.removeEventListener?.("change", callback);
  };
}

function getStandaloneSnapshot() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function getStandaloneServerSnapshot() {
  return false;
}

export function PwaRegister() {
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        if (cancelled) return;
        if (reg.waiting) {
          setUpdateReady(true);
        }
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (
              installing.state === "installed" &&
              navigator.serviceWorker.controller &&
              !cancelled
            ) {
              setUpdateReady(true);
            }
          });
        });
      })
      .catch(() => {
        // Ignore registration errors in dev or restricted environments
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!isOnline) {
    return (
      <div
        role="status"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 max-w-[calc(100vw-2rem)] bg-foreground text-background px-3.5 py-2 text-xs font-medium border border-border shadow-lg"
      >
        <WifiOff className="size-3.5 shrink-0" />
        <span>Offline mode — reconnect to verify check-ins</span>
      </div>
    );
  }

  if (updateReady) {
    return (
      <div
        role="status"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 max-w-[calc(100vw-2rem)] bg-card text-foreground px-3.5 py-2 text-xs font-medium border border-border shadow-lg"
      >
        <span className="truncate">A new version of Presently is available</span>
        <Button
          type="button"
          size="sm"
          onClick={() => window.location.reload()}
          className="h-6 px-2 text-[11px] gap-1 shrink-0"
        >
          <RefreshCw className="size-3" />
          Reload
        </Button>
      </div>
    );
  }

  return null;
}

export function InstallAppButton({ className }: { className?: string }) {
  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    getStandaloneServerSnapshot
  );
  const [promptEvent, setPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installedOverride, setInstalledOverride] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || isStandalone) return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalledOverride(true);
      setPromptEvent(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [isStandalone]);

  if (isStandalone || installedOverride || !promptEvent) return null;

  const handleInstall = async () => {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === "accepted") {
      setInstalledOverride(true);
    }
    setPromptEvent(null);
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleInstall}
      className={className}
    >
      <Download className="size-3.5" />
      Install app
    </Button>
  );
}
