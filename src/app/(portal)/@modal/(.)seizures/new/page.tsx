import { RouteDrawer } from "@/shared/ui/route-drawer";
import Page from "@/app/(portal)/seizures/new/page";

/**
 * `/seizures/new`, opened from inside the app — the same page, in a panel.
 *
 * The page is rendered exactly as it is, so there is one definition of this
 * screen whether it slides in over the list it was opened from or fills the
 * window on its own (a refresh, a bookmark, a link from outside).
 */
export default function SeizuresNewModal(props: PageProps<"/seizures/new">) {
  return (
    <RouteDrawer>
      <Page {...props} />
    </RouteDrawer>
  );
}
