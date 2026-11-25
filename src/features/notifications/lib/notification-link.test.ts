import { describe, expect, it } from "vitest";

import { notificationHref } from "./notification-link";

/**
 * A notification opens the thing it is about.
 *
 * Clicking a row in the centre used to mark it read and nothing else, leaving
 * the reader to find the note or the photograph by hand. These are the same
 * `route` values the server writes for the phone, so both ends land in the same
 * place.
 */
describe("where a notification opens", () => {
  it("opens a child's record when it names the child", () => {
    expect(
      notificationHref({ route: "student-detail", params: { kid_id: 164 } }),
    ).toBe("/students/164");
  });

  it("opens the medication log on the child it is about", () => {
    expect(
      notificationHref({ route: "medication-log", params: { kid_id: 164 } }),
    ).toBe("/students/164/medication-log");
  });

  it("opens the waiting pile for a post needing a decision", () => {
    expect(notificationHref({ route: "media-approvals" })).toBe(
      "/media/waiting",
    );
  });

  it("opens a child's gallery for a photo about that child", () => {
    expect(notificationHref({ route: "media", params: { kid_id: 171 } })).toBe(
      "/media/student/171",
    );
  });

  it("opens the note or the incident it is about", () => {
    expect(notificationHref({ route: "notes", params: { note_id: 9 } })).toBe(
      "/notes/9",
    );
    expect(
      notificationHref({ route: "incidents", params: { incident_id: 4 } }),
    ).toBe("/incidents/4");
  });

  it("opens the wall on the post that was posted", () => {
    expect(notificationHref({ route: "media", params: { post_id: 136 } })).toBe(
      "/media?post=136",
    );
    expect(
      notificationHref({ route: "media-approvals", params: { post_id: 136 } }),
    ).toBe("/media/waiting?post=136");
  });

  it("still reads the old app's deep link", () => {
    expect(
      notificationHref({
        url: "/route/students/redirectRoute/KidSessionScreen/id/42/student_name/Aditi",
      }),
    ).toBe("/students/42");
    expect(notificationHref({ url: "/route/notes" })).toBe("/notes");
  });

  it("says nothing rather than guessing", () => {
    expect(notificationHref(null)).toBeNull();
    expect(notificationHref({ route: "something-else" })).toBeNull();
  });
});
