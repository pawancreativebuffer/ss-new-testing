"use client";

import { useEffect } from "react";

/**
 * Loads the current address as a whole page, the way a refresh would.
 *
 * For a page that sits beside a panel route of the same section — `/staff/attendance`
 * next to `/staff/[id]`. Next tries panel routes before pages, so a click from
 * inside the app handed "attendance" to the staff panel as an id and it showed
 * a 404. A page load carries no "opened from" header, so nothing is
 * intercepted and the real page renders.
 */
export function FullPageLoad() {
  useEffect(() => {
    window.location.reload();
  }, []);

  return null;
}
