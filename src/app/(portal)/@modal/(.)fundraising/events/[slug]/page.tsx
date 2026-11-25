import { RouteDrawer } from "@/shared/ui/route-drawer";
import Page from "@/app/(portal)/fundraising/events/[slug]/page";

/**
 * `/fundraising/events/[slug]`, opened from inside the app — the same page, in a panel.
 *
 * The page is rendered exactly as it is, so there is one definition of this
 * screen whether it slides in over the list it was opened from or fills the
 * window on its own (a refresh, a bookmark, a link from outside).
 */
export default function FundraisingEventsSlugModal(
  props: PageProps<"/fundraising/events/[slug]">,
) {
  return (
    <RouteDrawer>
      <Page {...props} />
    </RouteDrawer>
  );
}
