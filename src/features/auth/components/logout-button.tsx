"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/features/auth/actions";

type WebSurface = "school-admin" | "user";

/** Logout trigger that calls the web logout server action for the given surface. */
export function LogoutButton({
  surface = "school-admin",
  variant = "outline",
  size = "default",
}: {
  surface?: WebSurface;
  variant?: "default" | "outline" | "ghost";
  size?: "default" | "icon";
}) {
  const [isPending, startTransition] = useTransition();
  const iconOnly = size === "icon";
  return (
    <Button
      variant={variant}
      size={size}
      disabled={isPending}
      aria-label={iconOnly ? "Log out" : undefined}
      title={iconOnly ? "Log out" : undefined}
      onClick={() =>
        startTransition(async () => void (await logoutAction(surface)))
      }
    >
      {iconOnly ? (
        <LogOut className="size-4" />
      ) : (
        <>
          <LogOut className="mr-2 size-4" /> Log out
        </>
      )}
    </Button>
  );
}
