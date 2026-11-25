import type { ReactNode } from "react";
import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { Logo } from "@/components/layout/logo";

/**
 * Public storefront shell (CLAUDE.md §1/§4 — the public website + commerce tier). Header +
 * footer reused by all `(public)` pages (job board, gift cards, events, CMS). Auth is optional
 * here; `src/proxy.ts` allowlists the public paths.
 */
const NAV = [
  { label: "Home", href: ROUTES.home },
  { label: "Donate", href: ROUTES.public.donate },
  { label: "Gift Cards", href: ROUTES.public.giftCards },
  { label: "Summer Camp", href: ROUTES.public.summerCamp },
  { label: "Jobs", href: ROUTES.public.jobList },
  { label: "About", href: ROUTES.public.aboutUs },
  { label: "Contact", href: ROUTES.public.contactUs },
];

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href={ROUTES.home}>
            <Logo />
          </Link>
          <nav className="flex items-center gap-6 text-sm">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
        {children}
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row">
          <span>© Super School · Plantation, FL</span>
          <div className="flex gap-4">
            <Link
              href={ROUTES.public.privacyPolicy}
              className="hover:text-foreground"
            >
              Privacy
            </Link>
            <Link href={ROUTES.public.terms} className="hover:text-foreground">
              Terms
            </Link>
            <Link href={ROUTES.public.faq} className="hover:text-foreground">
              FAQ
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
