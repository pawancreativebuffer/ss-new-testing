/**
 * TanStack Query client factory with sensible production defaults.
 * A factory (not a singleton) so the server creates a fresh client per request and
 * the browser keeps one stable client across renders (see `providers/query-provider`).
 */
import {
  defaultShouldDehydrateQuery,
  isServer,
  QueryClient,
} from "@tanstack/react-query";

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 min — avoids immediate refetch after hydration
        gcTime: 5 * 60 * 1000,
        retry: 1,
        /*
         * The phone and this share one database.
         *
         * A like tapped on the app, a note approved from a phone — none of it
         * showed here until the list happened to be refetched, so the two
         * surfaces disagreed for as long as a tab stayed open. Coming back to
         * the tab now asks again.
         */
        refetchOnWindowFocus: true,
        /* And every time a list is opened — the answer in hand may be a minute
           old and a minute is long enough for the phone to have changed it. */
        refetchOnMount: "always",
      },
      dehydrate: {
        // Include pending queries so streamed SSR works with prefetching.
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) ||
          query.state.status === "pending",
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

/** Returns a per-request client on the server, a stable singleton in the browser. */
export function getQueryClient() {
  if (isServer) return makeQueryClient();
  if (!browserQueryClient) browserQueryClient = makeQueryClient();
  return browserQueryClient;
}
