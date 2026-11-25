import { DrawerSkeleton } from "@/shared/ui/drawer-skeleton";
import { RouteDrawer } from "@/shared/ui/route-drawer";

/**
 * The panel, the instant it is asked for.
 *
 * Opening a record is a navigation, and the slot used to stay empty until the
 * server answered — so a click did nothing visible for as long as the query
 * took. This is the Suspense boundary for everything intercepted into the
 * panel: the drawer slides in at once and the page streams into it.
 */
export default function ModalLoading() {
  return (
    <RouteDrawer>
      <DrawerSkeleton />
    </RouteDrawer>
  );
}
