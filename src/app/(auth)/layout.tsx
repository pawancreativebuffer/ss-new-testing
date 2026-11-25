import type { ReactNode } from "react";
import Image from "next/image";

import { Logo } from "@/components/layout/logo";

/**
 * The way in — the form on the left, the school on the right.
 *
 * The card used to float alone in the middle of a cream page. Half a screen of
 * artwork gives the door a face: the same warm glows the app opens with, and
 * the building, the flag and the three children the school is actually for.
 *
 * On a phone the picture steps aside — a signing-in screen is a form, and a
 * form should not start below the fold.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      {/* The form's half. */}
      <div
        className="relative flex flex-col items-center justify-center bg-canvas px-6 py-10"
        style={{
          backgroundImage: [
            "radial-gradient(30rem 30rem at 0% -10%, rgba(255,71,87,0.14), rgba(255,71,87,0) 60%)",
            "radial-gradient(26rem 26rem at 100% 110%, rgba(217,119,6,0.12), rgba(217,119,6,0) 62%)",
          ].join(", "),
          backgroundRepeat: "no-repeat",
        }}
      >
        {/* The artwork carries the name — setting it beside the mark says it twice. */}
        <Logo size="xl" showText={false} className="mb-7" />
        {children}
        <p className="mt-8 text-xs text-muted-foreground">
          © {new Date().getFullYear()} SuperSchool
        </p>
      </div>

      {/* The school's half. Nothing to read, so nothing is lost when it is not
          drawn — a narrow window simply does without it. */}
      <div className="relative hidden overflow-hidden bg-primary-muted lg:block">
        <Image
          src="/login-bg.jpg"
          alt=""
          aria-hidden
          fill
          priority
          sizes="50vw"
          className="object-cover"
        />
        {/* A wash from the foot of the picture, so the words below sit on
            something rather than on whatever the photograph happens to be. */}
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-10">
          <p className="font-heading text-2xl font-bold text-white">
            One school, one place.
          </p>
          <p className="mt-1.5 max-w-sm text-sm text-white/85">
            Attendance, media, notes, goals and the day&apos;s incidents — the
            same records the phone carries, on a bigger screen.
          </p>
        </div>
      </div>
    </div>
  );
}
