/** Fundraising portal feature barrel (CLAUDE.md §4, Phase 10). */
export { EventsTable } from "./components/events-table";
export { EventForm } from "./components/event-form";
export { WebsiteDonationsTable } from "./components/website-donations-table";
export {
  getEventBySlug,
  getEventTotals,
  websiteDonationTotal,
} from "./services/fundraising.service";
export type { EventDetail, EventListItem, EventTotals } from "./types";
