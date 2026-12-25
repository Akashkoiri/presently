"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Clock,
  History,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Settings,
  Users,
  X,
  Crosshair,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ModeToggle } from "@/components/theme-toggle";
import { InstallAppButton } from "@/components/pwa-register";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { fetchMe, queryKeys, STALE_TIMES } from "@/lib/queries";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", shortLabel: "Home", icon: Clock, pmOnly: false },
  { href: "/history", label: "Attendance log", shortLabel: "Log", icon: History, pmOnly: false },
  { href: "/offices", label: "Geofence offices", shortLabel: "Offices", icon: MapPin, pmOnly: false },
  { href: "/team", label: "Team", shortLabel: "Team", icon: Users, pmOnly: true },
  { href: "/analytics", label: "Analytics", shortLabel: "Stats", icon: BarChart3, pmOnly: true },
  { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings, pmOnly: false },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [clockText, setClockText] = useState<string>("");
  const [signingOut, setSigningOut] = useState(false);

  const isLoginPage = pathname === "/login";
  const isKioskDisplay =
    pathname.startsWith("/kiosk/") && !pathname.startsWith("/kiosk/scan");
  const isOfflinePage = pathname === "/offline";
  const hideShell = isLoginPage || isKioskDisplay || isOfflinePage;

  const { data: currentUser = null, isError: meError, refetch: refetchMe } = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: STALE_TIMES.me,
    enabled: !hideShell,
  });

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
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  if (hideShell) {
    return <>{children}</>;
  }

  const isPm = currentUser?.appRole === "project_manager";
  const visibleNav = NAV_ITEMS.filter((item) => !item.pmOnly || isPm);
  const isRouteActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const currentNav = pathname.startsWith("/kiosk/scan")
    ? { label: "Scan kiosk QR" }
    : NAV_ITEMS.find((item) => isRouteActive(item.href)) ?? NAV_ITEMS[0];

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      const supabase = createClient();
      await supabase.auth.signOut().catch(() => {});
      queryClient.clear();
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
            const active = isRouteActive(item.href);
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
            {currentUser ? (
              <div className="size-7 bg-secondary border border-border text-[11px] font-mono font-medium flex items-center justify-center text-foreground shrink-0">
                {currentUser.initials}
              </div>
            ) : (
              <Skeleton className="size-7 shrink-0" />
            )}
            <div className="min-w-0 leading-tight flex-1">
              {currentUser ? (
                <>
                  <p className="text-xs font-medium text-foreground truncate">
                    {currentUser.name}
                  </p>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate mt-0.5">
                    {roleLabel}
                  </p>
                </>
              ) : meError ? (
                <button
                  type="button"
                  onClick={() => void refetchMe()}
                  className="text-xs text-destructive hover:underline text-left"
                >
                  Profile error — retry
                </button>
              ) : (
                <div className="flex flex-col gap-1" aria-busy="true">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              )}
            </div>
          </div>
          <InstallAppButton className="w-full h-8 px-2.5 justify-center gap-1.5" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSignOut}
            disabled={signingOut}
            className="w-full h-8 px-2.5 justify-center gap-1.5"
          >
            {signingOut ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <LogOut className="size-3.5" />
            )}
            Sign out
          </Button>
        </div>
      </aside>

      {/* Mobile slide-over navigation */}
      <div
        id="mobile-nav-drawer"
        role="dialog"
        aria-modal={mobileOpen ? "true" : undefined}
        aria-label="Navigation menu"
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={cn(
          "fixed inset-0 z-50 md:hidden flex",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none"
        )}
      >
        <button
          type="button"
          tabIndex={mobileOpen ? 0 : -1}
          aria-label="Close navigation menu"
          data-open={mobileOpen}
          className="mobile-drawer-backdrop fixed inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
        />
        <aside
          data-open={mobileOpen}
          className="mobile-drawer-panel relative z-10 w-64 max-w-[80vw] bg-sidebar border-r border-border h-full flex flex-col"
        >
          <div className="h-14 px-4 flex items-center justify-between border-b border-border">
            <div className="flex items-center gap-2.5">
              <div className="size-6 bg-foreground text-background flex items-center justify-center">
                <Crosshair className="size-3.5" strokeWidth={2} />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                Presently
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </div>
          <nav className="flex-1 p-2.5 flex flex-col gap-0.5">
            {visibleNav.map((item) => {
              const active = isRouteActive(item.href);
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
              {currentUser ? (
                <>
                  <p className="font-medium text-foreground truncate">
                    {currentUser.name}
                  </p>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-0.5">
                    {roleLabel}
                  </p>
                </>
              ) : (
                <div className="flex flex-col gap-1" aria-busy="true">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              )}
            </div>
            <InstallAppButton className="w-full h-9 px-3 justify-center gap-1.5" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              disabled={signingOut}
              className="w-full h-9 px-3 justify-center gap-1.5"
            >
              {signingOut ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogOut className="size-3.5" />
              )}
              Sign out
            </Button>
          </div>
        </aside>
      </div>

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-border bg-card px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              className="md:hidden -ml-1.5 text-foreground hover:bg-muted border border-transparent hover:border-border"
            >
              <Menu className="size-4" />
            </Button>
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

        <main className="flex-1 min-w-0 pb-16 md:pb-0">{children}</main>

        {/* Mobile-first bottom navigation bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-card/95 backdrop-blur border-t border-border flex items-stretch justify-around px-1"
        >
          {visibleNav.slice(0, 5).map((item) => {
            const active = isRouteActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground"
                )}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="size-4" strokeWidth={active ? 2.2 : 1.75} />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
