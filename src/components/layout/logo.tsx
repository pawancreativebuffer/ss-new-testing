import Image from "next/image";

import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

/**
 * The school's own mark — the same one the phone app opens with.
 *
 * It used to be a lightning bolt from an icon set in a coloured square, which
 * belonged to nobody: a person moving between the app and this portal had no
 * sign they were in the same place. The artwork is the brand's, so it is drawn
 * as it is, with no square around it.
 */
export function Logo({
  className,
  size = "md",
  showText = true,
  subtitle,
}: {
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  showText?: boolean;
  subtitle?: string;
}) {
  /*
   * The mark is wider than it is tall (roughly 3:2), so the box follows suit.
   * It is drawn at the size it is shown at rather than scaled up afterwards —
   * a scaled bitmap on a sign-in screen looks exactly like what it is.
   */
  const height =
    size === "xl" ? 76 : size === "lg" ? 40 : size === "sm" ? 26 : 32;

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <Image
        src="/logo.png"
        alt={siteConfig.shortName}
        width={Math.round(height * 1.55)}
        height={height}
        className="shrink-0 object-contain"
        priority
      />
      {showText ? (
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">{siteConfig.shortName}</span>
          {subtitle ? (
            <span className="text-xs text-muted-foreground">{subtitle}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
