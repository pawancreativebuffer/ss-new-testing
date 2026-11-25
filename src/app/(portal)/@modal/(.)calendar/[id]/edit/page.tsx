import { RouteDrawer } from "@/shared/ui/route-drawer";
import Page from "@/app/(portal)/calendar/[id]/edit/page";

/**
 * `/calendar/[id]/edit`, opened from inside the app — the same page, in a panel.
 *
 * The page is rendered exactly as it is, so there is one definition of this
 * screen whether it slides in over the list it was opened from or fills the
 * window on its own (a refresh, a bookmark, a link from outside).
 */
export default function CalendarIdEditModal(
  props: PageProps<"/calendar/[id]/edit">,
) {
  return (
    <RouteDrawer>
      <Page {...props} />
    </RouteDrawer>
  );
}
