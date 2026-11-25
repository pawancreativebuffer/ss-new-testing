import { RouteDrawer } from "@/shared/ui/route-drawer";
import Page from "@/app/(portal)/seizures/[id]/logs/page";

/**
 * `/seizures/[id]/logs`, opened from inside the app — the same page, in a panel.
 *
 * The page is rendered exactly as it is, so there is one definition of this
 * screen whether it slides in over the list it was opened from or fills the
 * window on its own (a refresh, a bookmark, a link from outside).
 */
export default function SeizuresIdLogsModal(
  props: PageProps<"/seizures/[id]/logs">,
) {
  return (
    <RouteDrawer>
      <Page {...props} />
    </RouteDrawer>
  );
}
