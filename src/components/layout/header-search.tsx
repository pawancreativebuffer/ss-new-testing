"use client";

/**
 * The header's search — an input with its answers underneath it.
 *
 * It used to open a dialog in the middle of the screen: the page went dark, the
 * box appeared somewhere else, and the thing you had just clicked was gone. A
 * search box should answer where it stands, so the results drop under the
 * input, in its width, and the page stays where it was. ⌘K puts the cursor
 * here rather than opening anything.
 *
 * What it searches is the nav the current role can actually reach — the same
 * filtered map the sidebar draws, so nothing is offered that would only end in
 * a redirect.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import {
  filterNavForAccess,
  SCHOOL_ADMIN_NAV,
} from "@/components/layout/nav-config";

interface Target {
  label: string;
  href: string;
  hint: string;
  icon: LucideIcon;
}

/** How many answers the panel shows before it stops. */
const LIMIT = 7;

export function HeaderSearch() {
  const router = useRouter();
  const { user, isPartTimeTeacher, levels } = useAuth();
  const role = user?.role ?? null;

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  /*
   * The modules, not the pages inside them.
   *
   * Typing "students" wants Student Management, not a list of five pages under
   * it that all start with the same word — the section opens on its first page
   * anyway, and its tabs are right there once it does.
   */
  const targets = useMemo<Target[]>(
    () =>
      filterNavForAccess(SCHOOL_ADMIN_NAV, { role, isPartTimeTeacher, levels })
        .flatMap((group) =>
          group.items.map((item) => ({
            label: item.label,
            /* A section with tabs has no href of its own; it opens on the
               first tab this person may see. */
            href: item.href ?? item.tabs?.[0]?.href ?? "",
            hint: group.label,
            icon: item.icon,
          })),
        )
        .filter((t) => t.href),
    [role, isPartTimeTeacher, levels],
  );

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    /* Empty box, the pages people actually jump to — an empty panel would be a
       dropdown that says nothing. */
    if (!term) return targets.slice(0, LIMIT);
    return targets
      .filter((t) => t.label.toLowerCase().includes(term))
      .slice(0, LIMIT);
  }, [query, targets]);

  /* ⌘K / Ctrl-K puts the cursor in the box instead of opening a window. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* A click anywhere else is the ordinary way to dismiss a dropdown. */
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    router.push(href);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, results.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      const target = results[active];
      if (target) {
        event.preventDefault();
        go(target.href);
      }
    }
  };

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          /* A new word, a new list — the highlight goes back to the top with
             it rather than staying on a row that has moved. */
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search modules…"
        aria-label="Search modules"
        aria-expanded={open}
        role="combobox"
        aria-controls="header-search-results"
        className="h-10 w-full rounded-control border border-border bg-background pr-3 pl-9 text-sm text-foreground transition-colors outline-none placeholder:text-placeholder focus:border-ring/60"
      />
      {open ? (
        <div
          id="header-search-results"
          role="listbox"
          className="absolute top-[calc(100%+0.4rem)] right-0 left-0 z-50 overflow-hidden rounded-card border border-border bg-popover py-1 shadow-pop"
        >
          {results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              Nothing matches “{query.trim()}”.
            </p>
          ) : (
            results.map((target, index) => (
              <button
                key={target.href}
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => go(target.href)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors",
                  index === active
                    ? "bg-primary-muted text-primary-muted-foreground"
                    : "text-foreground hover:bg-muted",
                )}
              >
                <target.icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{target.label}</span>
                <span className="ml-auto shrink-0 text-[12px] text-muted-foreground">
                  {index === active ? (
                    <CornerDownLeft className="size-3.5" />
                  ) : (
                    target.hint
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
