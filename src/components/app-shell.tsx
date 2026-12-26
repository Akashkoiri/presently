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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { fetchFeatureFlags, fetchMe, queryKeys, STALE_TIMES } from "@/lib/queries";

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

  const { data: featureFlagsData } = useQuery({
    queryKey: queryKeys.featureFlags,
    queryFn: ({ signal }) => fetchFeatureFlags(signal),
    staleTime: STALE_TIMES.me,
    enabled: !hideShell && Boolean(currentUser),
  });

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
  const analyticsEnabled = featureFlagsData?.flags.analytics ?? true;
  const visibleNav = NAV_ITEMS.filter(
    (item) =>
      (!item.pmOnly || isPm) &&
      (item.href !== "/analytics" || analyticsEnabled)
  );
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
    <div className="min-h-dvh flex bg-background">
      {/* Desktop sidebar rail */}
      <aside className="hidden md:flex md:w-56 lg:w-60 shrink-0 flex-col border-r border-border bg-sidebar sticky top-0 h-screen">
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-border/70">
          <div className="size-7 rounded-md bg-foreground text-background flex items-center justify-center shrink-0">
            <Crosshair className="size-3.5" strokeWidth={2} />
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-sm font-semibold tracking-tight text-foreground">
              Presently
            </span>
            <span className="text-[10px] font-medium text-muted-foreground mt-0.5">
              Geofence Ops
            </span>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 px-2.5 py-3 flex flex-col gap-0.5"
        >
          {visibleNav.map((item) => {
            const active = isRouteActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 px-3 h-9 rounded-md text-[13px] font-medium transition-colors",
                  active
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/70"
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

        <div className="p-3 border-t border-border bg-card/50 empty:hidden">
          <InstallAppButton className="w-full h-8 px-2.5 justify-center gap-1.5" />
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
          className="mobile-drawer-panel relative z-10 w-64 max-w-[80vw] bg-sidebar border-r border-border h-full flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
        >
          <div className="h-14 px-4 flex items-center justify-between border-b border-border/70">
            <div className="flex items-center gap-2.5">
              <div className="size-7 rounded-md bg-foreground text-background flex items-center justify-center">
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
                    "flex items-center gap-2.5 px-3 h-10 rounded-md text-sm font-medium transition-colors",
                    active
                      ? "bg-card text-foreground shadow-xs ring-1 ring-border/70"
                      : "text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60"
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
          <div className="p-3 border-t border-border bg-card/50 empty:hidden">
            <InstallAppButton className="w-full h-9 px-3 justify-center gap-1.5" />
          </div>
        </aside>
      </div>

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-14 pt-[env(safe-area-inset-top)] border-b border-border bg-card/85 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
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
              <h1 className="text-sm font-semibold tracking-tight text-foreground truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ModeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Open profile menu"
                className="size-8 rounded-full border border-border bg-secondary text-[11px] font-mono font-semibold text-foreground flex items-center justify-center shrink-0 hover:bg-muted hover:border-foreground/25 data-popup-open:border-primary/60 data-popup-open:ring-2 data-popup-open:ring-primary/25 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                {currentUser ? (
                  currentUser.initials
                ) : (
                  <Skeleton className="size-full rounded-full" />
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={8}
                className="w-64 rounded-xl border border-border bg-popover/95 backdrop-blur-xl p-1.5 shadow-xl shadow-black/15 dark:shadow-black/50 ring-1 ring-foreground/5"
              >
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="p-0 font-normal">
                    {currentUser ? (
                      <div className="rounded-lg bg-muted/40 border border-border/60 p-3 flex items-start gap-3">
                        <div className="size-9 rounded-full bg-primary/12 text-primary border border-primary/25 font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                          {currentUser.initials}
                        </div>
                        <div className="flex flex-col min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground leading-tight truncate">
                            {currentUser.name}
                          </p>
                          {currentUser.email && (
                            <p className="text-[11px] text-muted-foreground leading-tight truncate mt-0.5">
                              {currentUser.email}
                            </p>
                          )}
                          <span className="inline-flex items-center self-start mt-2 px-1.5 py-0.5 rounded-md bg-background/80 border border-border/70 text-[10px] font-mono uppercase tracking-wider text-muted-foreground leading-none">
                            {roleLabel}
                          </span>
                        </div>
                      </div>
                    ) : meError ? (
                      <div className="p-2.5">
                        <button
                          type="button"
                          onClick={() => void refetchMe()}
                          className="text-xs text-destructive hover:underline text-left"
                        >
                          Profile error — retry
                        </button>
                      </div>
                    ) : (
                      <div
                        className="rounded-lg bg-muted/40 border border-border/60 p-3 flex items-center gap-3"
                        aria-busy="true"
                      >
                        <Skeleton className="size-9 rounded-full shrink-0" />
                        <div className="flex flex-col gap-1.5 flex-1">
                          <Skeleton className="h-3.5 w-28" />
                          <Skeleton className="h-2.5 w-36" />
                        </div>
                      </div>
                    )}
                  </DropdownMenuLabel>
                </DropdownMenuGroup>

                <DropdownMenuSeparator className="my-1.5 mx-1 bg-border/70" />

                <DropdownMenuGroup>
                  <DropdownMenuItem
                    className="rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer"
                    onClick={() => router.push("/history")}
                  >
                    <History className="size-3.5 text-muted-foreground" />
                    Attendance log
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer"
                    onClick={() => router.push("/settings")}
                  >
                    <Settings className="size-3.5 text-muted-foreground" />
                    Settings
                  </DropdownMenuItem>
                </DropdownMenuGroup>

                <DropdownMenuSeparator className="my-1.5 mx-1 bg-border/70" />

                <DropdownMenuItem
                  variant="destructive"
                  disabled={signingOut}
                  onClick={handleSignOut}
                  className="rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer"
                >
                  {signingOut ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <LogOut className="size-3.5" />
                  )}
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main key={pathname} className="flex-1 min-w-0 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0 page-enter">
          {children}
        </main>

        {/* Mobile-first floating bottom navigation dock */}
        <div className="md:hidden fixed inset-x-0 bottom-0 z-30 pointer-events-none px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <nav
            aria-label="Mobile quick navigation"
            className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-1.5 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.18)] dark:border-white/10 dark:bg-card/80 dark:shadow-[0_14px_38px_-6px_rgba(0,0,0,0.72)] ring-1 ring-black/[0.03] dark:ring-white/[0.04] flex items-center gap-1"
          >
            {visibleNav.slice(0, 5).map((item) => {
              const active = isRouteActive(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "group relative flex-1 min-w-0 h-[52px] rounded-xl flex flex-col items-center justify-center gap-1 px-1 transition-all duration-200 ease-out motion-reduce:transition-none active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                    active
                      ? "bg-primary/12 text-primary ring-1 ring-primary/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] dark:bg-primary/15 dark:ring-primary/30 forced-colors:border forced-colors:border-[Highlight]"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon
                    className={cn(
                      "size-[18px] shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none",
                      active ? "scale-105 text-primary" : "group-hover:scale-105"
                    )}
                    strokeWidth={active ? 2.2 : 1.75}
                  />
                  <span
                    className={cn(
                      "text-[10.5px] leading-none tracking-[0.01em] truncate max-w-full",
                      active ? "font-semibold text-primary" : "font-medium"
                    )}
                  >
                    {item.shortLabel}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </div>
  );
}
