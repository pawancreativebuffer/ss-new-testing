"use client";

/**
 * Headless state + data hook for server-paginated lists. Centralizes the debounced
 * search, feature filters, sorting, page state, and the TanStack Query wiring so every
 * feature table shares one well-tested control flow (instead of re-implementing it per
 * feature).
 *
 * The `fetcher` receives `{ page, pageSize, search, sortBy, sortDir, ...filters }` and
 * returns a `PageResult<T>` (the shape every list server-action/service returns).
 *
 * **URL sync** — when a `urlKey` is provided, page / page-size / search / sort / filters
 * are mirrored into the URL query string (namespaced by `urlKey`, so several tables can
 * coexist on one page). This preserves the list state across Back navigation and page
 * refresh, and makes list views shareable/bookmarkable. Writes use the History API
 * (`replaceState`) so they never trigger a server round-trip.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import type { PageResult } from "@/server/repositories/_shared";

export type SortDir = "asc" | "desc";
export interface SortState {
  sortBy: string;
  sortDir: SortDir;
}

export interface UsePaginatedListParams<T, F extends Record<string, unknown>> {
  /** Base query key, e.g. ["students"]. Page/search/filters/sort are appended automatically. */
  queryKey: readonly unknown[];
  pageSize?: number;
  /** Feature-owned filters (e.g. `{ status: "all" }`). Changing one resets to page 1. */
  initialFilters: F;
  /** Default column sort (applied until the user clicks a header). */
  initialSort?: SortState | null;
  /**
   * Namespace for URL-synced state. When set, page/size/search/sort/filters live in the
   * URL query string (prefixed by `${urlKey}.`), preserving state across Back + refresh.
   * Use a distinct key per table when a page renders more than one list.
   */
  urlKey?: string;
  fetcher: (
    params: {
      page: number;
      pageSize: number;
      search?: string;
      sortBy?: string;
      sortDir?: SortDir;
    } & F,
  ) => Promise<PageResult<T>>;
}

/** Coerce a URL string back to the type of the matching default filter value. */
function coerce(raw: string, sample: unknown): unknown {
  if (typeof sample === "number") {
    const n = Number(raw);
    return Number.isNaN(n) ? sample : n;
  }
  if (typeof sample === "boolean") return raw === "true";
  return raw;
}

export function usePaginatedList<T, F extends Record<string, unknown>>({
  queryKey,
  pageSize: initialPageSize = 10,
  initialFilters,
  initialSort = null,
  urlKey,
  fetcher,
}: UsePaginatedListParams<T, F>) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<F>(initialFilters);
  const [sort, setSort] = useState<SortState | null>(initialSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);

  const prefix = urlKey ? `${urlKey}.` : "";
  // Tracks the last committed search so hydration doesn't spuriously reset the page.
  const lastSearch = useRef(search);

  // Hydrate state from the URL once on mount (client only). Runs before the first URL
  // write (which is skipped) so restored deep-links/back-navigations aren't clobbered.
  // This is a deliberate one-time sync from an external system (the browser URL) — doing
  // it in an effect (rather than a lazy initializer) keeps SSR output equal to the first
  // client render, avoiding hydration mismatches on the search input / sort headers.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!urlKey || typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get(`${prefix}q`);
    const pg = sp.get(`${prefix}page`);
    const sz = sp.get(`${prefix}size`);
    const sb = sp.get(`${prefix}sort`);
    const sd = sp.get(`${prefix}dir`);

    if (q !== null) {
      setSearchInput(q);
      setSearch(q);
      lastSearch.current = q;
    }
    if (pg !== null && Number.isFinite(Number(pg)))
      setPage(Math.max(1, Number(pg)));
    if (sz !== null && Number.isFinite(Number(sz)))
      setPageSizeState(Number(sz));
    if (sb) setSort({ sortBy: sb, sortDir: sd === "desc" ? "desc" : "asc" });

    let nextFilters: F | null = null;
    for (const key of Object.keys(initialFilters)) {
      const raw = sp.get(`${prefix}f_${key}`);
      if (raw !== null) {
        nextFilters ??= { ...initialFilters };
        (nextFilters as Record<string, unknown>)[key] = coerce(
          raw,
          initialFilters[key],
        );
      }
    }
    if (nextFilters) setFilters(nextFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Debounce the search box; reset to page 1 only when the term genuinely changes.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      if (next !== lastSearch.current) {
        lastSearch.current = next;
        setSearch(next);
        setPage(1);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Mirror committed state into the URL. The first run is skipped so the mount-time
  // hydration (above) is not overwritten with defaults.
  const firstWrite = useRef(true);
  useEffect(() => {
    if (!urlKey || typeof window === "undefined") return;
    if (firstWrite.current) {
      firstWrite.current = false;
      return;
    }
    const sp = new URLSearchParams(window.location.search);
    const set = (k: string, v: string | null) => {
      if (v == null || v === "") sp.delete(`${prefix}${k}`);
      else sp.set(`${prefix}${k}`, v);
    };
    set("q", search || null);
    set("page", page > 1 ? String(page) : null);
    set("size", pageSize !== initialPageSize ? String(pageSize) : null);
    set("sort", sort?.sortBy ?? null);
    set("dir", sort ? sort.sortDir : null);
    for (const key of Object.keys(initialFilters)) {
      const value = (filters as Record<string, unknown>)[key];
      const isDefault = value === initialFilters[key];
      set(
        `f_${key}`,
        isDefault || value == null || value === "" ? null : String(value),
      );
    }
    const query = sp.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, page, pageSize, sort, filters]);

  const setFilter = useCallback(<K extends keyof F>(key: K, value: F[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }, []);

  /** Every filter at once — what the filter panel's Apply hands back. */
  const applyFilters = useCallback((next: F) => {
    setFilters(next);
    setPage(1);
  }, []);

  const setPageSize = useCallback((size: number) => {
    setPageSizeState(size);
    setPage(1);
  }, []);

  /** Toggle sort for a column: new column → asc; same column → flip asc/desc. */
  const toggleSort = useCallback((sortBy: string) => {
    setSort((prev) =>
      prev && prev.sortBy === sortBy
        ? { sortBy, sortDir: prev.sortDir === "asc" ? "desc" : "asc" }
        : { sortBy, sortDir: "asc" },
    );
    setPage(1);
  }, []);

  const query = useQuery({
    queryKey: [...queryKey, { page, pageSize, search, filters, sort }],
    queryFn: () =>
      fetcher({
        page,
        pageSize,
        search: search || undefined,
        sortBy: sort?.sortBy,
        sortDir: sort?.sortDir,
        ...filters,
      }),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const totalPages = data?.totalPages ?? 1;

  /*
   * Back to the last page that exists.
   *
   * Delete the only row on the last page and the list is asked for a page the
   * server no longer has: it answers with nothing, and the footer reads "Page 9
   * of 8 · Showing 161 to 160 of 159 entries" over an empty table. The answer
   * that came back is what says how many pages there are, so the page is
   * corrected the moment it does — but only from a fresh answer, never from the
   * previous page's rows still on screen while the new ones load.
   */
  if (!query.isPlaceholderData && data && page > totalPages) {
    setPage(Math.max(1, totalPages));
  }

  return {
    rows: data?.items ?? [],
    total: data?.total ?? 0,
    /* Clamped as well as corrected: the answer that overshot is still on
       screen for the moment it takes the right page to arrive, and the footer
       counts from this number. */
    page: Math.min(data?.page ?? page, Math.max(1, totalPages)),
    pageSize,
    totalPages,
    isFetching: query.isFetching,
    /*
     * The fetch failed, as opposed to the school having no such records.
     *
     * Without this every table in the product answered a timed-out or refused
     * request with "No records found." — the office read it as the data being
     * gone. The table says what happened instead, and `retry` is the button it
     * offers.
     */
    isError: query.isError,
    retry: () => {
      void query.refetch();
    },
    searchInput,
    setSearchInput,
    filters,
    setFilter,
    applyFilters,
    setPageSize,
    goToPage: setPage,
    sort,
    setSort,
    toggleSort,
  };
}
