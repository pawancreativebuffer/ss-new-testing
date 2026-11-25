"use client";

/**
 * Portal top bar — mobile nav trigger, breadcrumbs slot, global search (⌘K),
 * notifications bell, and the user menu. Reads the authenticated user from the
 * auth context and wires logout via a server action.
 */
import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bell, LogOut, Menu, PanelLeft, Repeat } from "lucide-react";

import { ROLE, ROLE_LABEL, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getInitials } from "@/lib/format";
import { useUiStore } from "@/stores/ui-store";
import { useAuth } from "@/providers/auth-provider";
import { SidebarFooter, SidebarNav } from "@/components/layout/app-sidebar";
import { HeaderSearch } from "@/components/layout/header-search";
import { Logo } from "@/components/layout/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  linkedAccountsAction,
  logoutAction,
  switchAccountAction,
} from "@/features/auth";
import { unseenCountAction } from "@/features/notifications";

type WebSurface = "school-admin" | "user";

/** What this portal admits — the same set the proxy lets through. */
const PORTAL_ROLES: readonly Role[] = [
  ROLE.TEACHER,
  ROLE.SCHOOL_ADMIN,
  ROLE.CUSTOM,
];

export function AppHeader({
  breadcrumbs,
  logoutSurface = "school-admin",
}: {
  breadcrumbs?: ReactNode;
  logoutSurface?: WebSurface;
}) {
  const { user, roleName } = useAuth();
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Unseen-notification count drives the bell's red dot. Keyed under ["notifications", …]
  // so the notification center's `invalidateQueries(["notifications"])` refreshes it after
  // marking items read. Refetches on window focus/interval to stay reasonably live.
  const { data: unseenCount = 0 } = useQuery({
    queryKey: ["notifications", "unseen-count"],
    queryFn: () => unseenCountAction(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const onLogout = () => {
    startTransition(async () => {
      await logoutAction(logoutSurface);
    });
  };

  /*
   * The other account this person holds.
   *
   * A member of staff whose own child attends the school has a second account
   * under the same phone number, and signing in only ever opens one of them.
   * Only accounts this portal admits are offered: a parent account has no
   * screens here, and switching into one would land on the login page.
   */
  const { data: linkedAccounts = [] } = useQuery({
    queryKey: ["auth", "linked-accounts"],
    queryFn: () => linkedAccountsAction(),
    staleTime: 5 * 60_000,
  });
  const switchable = linkedAccounts.filter((account) =>
    PORTAL_ROLES.includes(account.role as Role),
  );

  const onSwitch = (userId: number) => {
    startTransition(async () => {
      const result = await switchAccountAction(userId);
      // The cookie now names somebody else; the page has to be read again as
      // them rather than patched with what the old session returned.
      if (!result.error) window.location.assign(ROUTES.schoolAdmin.dashboard);
    });
  };

  const roleLabel =
    roleName ??
    (user?.role != null ? ROLE_LABEL[user.role as Role] : undefined);

  return (
    /* The same height as the sidebar's logo band, so the two hairlines under
       them read as one line across the screen. */
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-5">
      {/* Desktop sidebar toggle (collapse / expand) */}
      <Button
        variant="ghost"
        size="icon"
        className="hidden md:inline-flex"
        aria-label="Toggle sidebar"
        onClick={toggleSidebar}
      >
        <PanelLeft className="size-4.5" />
      </Button>

      {/* Mobile nav trigger → full sidebar nav in a drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open menu"
            />
          }
        >
          <Menu className="size-5" />
        </SheetTrigger>
        <SheetContent
          side="left"
          className="flex w-64 flex-col gap-0 bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center justify-center border-b px-4">
            <Logo size="lg" />
          </div>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
          <SidebarFooter />
        </SheetContent>
      </Sheet>

      {/* `shrink-0` cancelled the `min-w-0` beside it, so at 768px a deep
          trail pushed the account and logout trigger past the right edge of a
          shell that clips its overflow — the way out of the portal was gone.
          The trail gives way instead; it is the one thing here that repeats
          what the page already says. */}
      <div className="hidden min-w-0 overflow-hidden md:block">
        {breadcrumbs}
      </div>

      {/* The search answers under itself — see `HeaderSearch`. */}
      <div className="flex flex-1 justify-center px-1 sm:px-3">
        <HeaderSearch />
      </div>

      {/* Notifications */}
      <Button
        variant="ghost"
        size="icon"
        className="relative rounded-control"
        aria-label="Notifications"
        render={<Link href={ROUTES.schoolAdmin.notifications} />}
      >
        <Bell className="size-4.5" />
        {unseenCount > 0 ? (
          <span
            className="absolute top-2 right-2 size-1.5 rounded-full bg-primary ring-2 ring-background"
            aria-hidden
          />
        ) : null}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              aria-label="Account"
              /* No hover on the account chip: it is the person's own name,
                 not a control that needs to announce itself. */
              className="h-11 gap-2.5 rounded-control px-1.5 hover:bg-transparent aria-expanded:bg-transparent sm:pr-3"
            />
          }
        >
          <Avatar className="size-8 border border-border">
            <AvatarFallback className="bg-primary-muted text-xs font-semibold text-primary-muted-foreground">
              {getInitials(user?.name)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden min-w-0 flex-col items-start leading-tight sm:flex">
            <span className="max-w-[10rem] truncate text-sm font-semibold">
              {user?.name ?? "Account"}
            </span>
            {roleLabel ? (
              <span className="text-xs font-normal text-muted-foreground">
                {roleLabel}
              </span>
            ) : null}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="flex flex-col">
            <span className="truncate">{user?.name ?? "Account"}</span>
            {user?.email ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            render={<Link href={ROUTES.schoolAdmin.settings} />}
          >
            Settings
          </DropdownMenuItem>
          {switchable.map((account) => (
            <DropdownMenuItem
              key={account.id}
              onClick={() => onSwitch(account.id)}
              disabled={isPending}
            >
              <Repeat className="mr-2 size-4" /> Switch to {account.role_label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem
            variant="destructive"
            onClick={onLogout}
            disabled={isPending}
          >
            <LogOut className="mr-2 size-4" /> Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
