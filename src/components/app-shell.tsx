"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Clock,
  History,
  LogOut,
  MapPin,
  Menu,
  Users,
  X,
  Crosshair,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ModeToggle } from "@/components/theme-toggle";
import { createClient } from "@/lib/supabase/client";
import { getCached, invalidateCache, setCached } from "@/lib/client-cache";
import type { TeamMember } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Check-in desk", icon: Clock, pmOnly: false },
  { href: "/history", label: "Attendance log", icon: History, pmOnly: false },
  { href: "/offices", label: "Geofence offices", icon: MapPin, pmOnly: false },
  { href: "/team", label: "Team roster", icon: Users, pmOnly: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [clockText, setClockText] = useState<string>("");
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(
    () => getCached<TeamMember>("me") ?? null
  );
  const [signingOut, setSigningOut] = useState(false);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString(undefined, {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isLoginPage) return;
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) return null;
        return res.json() as Promise<{ user: TeamMember }>;
      })
      .then((json) => {
        if (!active || !json?.user) return;
        setCached("me", json.user);
        setCurrentUser(json.user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLoginPage, pathname]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  const isPm = currentUser?.appRole === "project_manager";
  const visibleNav = NAV_ITEMS.filter((item) => !item.pmOnly || isPm);
  const currentNav =
    NAV_ITEMS.find((item) => item.href === pathname) ?? NAV_ITEMS[0];

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      const supabase = createClient();
      await supabase.auth.signOut().catch(() => {});
      invalidateCache("me", "bootstrap", "attendance", "offices", "team");
      setCurrentUser(null);
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const roleLabel =
    currentUser?.appRole === "project_manager"
      ? "Project Manager"
      : currentUser
        ? "Developer"
        : "Signed in";

  return (
    <div className="min-h-screen flex bg-background">
      {/* Desktop sidebar rail */}
      <aside className="hidden md:flex md:w-56 lg:w-60 shrink-0 flex-col border-r border-border bg-sidebar sticky top-0 h-screen">
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-border">
          <div className="size-6 bg-foreground text-background flex items-center justify-center shrink-0">
            <Crosshair className="size-3.5" strokeWidth={2} />
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-sm font-semibold tracking-tight text-foreground">
              Presently
            </span>
            <span className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground mt-0.5">
              Geofence Ops
            </span>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 px-2.5 py-4 flex flex-col gap-0.5"
        >
          <p className="px-2.5 pb-2 text-[10px] font-mono uppercase tracking-[0.1em] text-muted-foreground">
            Workspace
          </p>
          {visibleNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 px-2.5 h-9 text-[13px] font-medium transition-colors border-l-2",
                  active
                    ? "bg-card text-foreground border-l-primary border-y border-r border-y-border border-r-border"
                    : "text-muted-foreground border-l-transparent hover:text-foreground hover:bg-sidebar-accent/70"
                )}
                aria-current={active ? "page" : undefined}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                  strokeWidth={1.75}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border bg-card/50 flex flex-col gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="size-7 bg-secondary border border-border text-[11px] font-mono font-medium flex items-center justify-center text-foreground shrink-0">
              {currentUser?.initials ?? "—"}
            </div>
            <div className="min-w-0 leading-tight flex-1">
              <p className="text-xs font-medium text-foreground truncate">
                {currentUser?.name ?? "Loading..."}
              </p>
              <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate mt-0.5">
                {roleLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="w-full h-8 px-2.5 border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <LogOut className="size-3.5" />
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      {/* Mobile slide-over navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-foreground/30 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-sidebar border-r border-border h-full flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="size-6 bg-foreground text-background flex items-center justify-center">
                  <Crosshair className="size-3.5" strokeWidth={2} />
                </div>
                <span className="text-sm font-semibold tracking-tight">
                  Presently
                </span>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <nav className="flex-1 p-2.5 flex flex-col gap-0.5">
              {visibleNav.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 h-10 text-sm font-medium border-l-2",
                      active
                        ? "bg-card text-foreground border-l-primary border-y border-r border-y-border border-r-border"
                        : "text-muted-foreground border-l-transparent"
                    )}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon
                      className={cn(
                        "size-4",
                        active ? "text-primary" : "text-muted-foreground"
                      )}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="p-3 border-t border-border bg-card/50 flex flex-col gap-2">
              <div className="text-xs leading-tight">
                <p className="font-medium text-foreground truncate">
                  {currentUser?.name ?? "Loading..."}
                </p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-0.5">
                  {roleLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full h-9 px-3 border border-border bg-background text-xs font-medium text-foreground flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <LogOut className="size-3.5" />
                {signingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-border bg-card px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 -ml-1.5 text-foreground hover:bg-muted border border-transparent hover:border-border"
            >
              <Menu className="size-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-mono text-muted-foreground hidden sm:inline">
                presently /
              </span>
              <h1 className="text-sm font-semibold tracking-tight text-foreground truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
              <span className="size-1.5 bg-primary inline-block" aria-hidden />
              <span className="font-mono text-[11px] uppercase tracking-wider">
                Server validation
              </span>
            </div>
            <div className="h-4 w-px bg-border hidden sm:block" />
            <time
              className="font-mono text-xs tabular-nums text-foreground font-medium"
              aria-label="Current local time"
            >
              {clockText || "--:--:--"}
            </time>
            <div className="h-4 w-px bg-border" />
            <ModeToggle />
          </div>
        </header>

        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
