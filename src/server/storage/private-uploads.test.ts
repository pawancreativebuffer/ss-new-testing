import { describe, expect, it } from "vitest";

import {
  incidentIdFromUploadPath,
  isPrivateUploadPath,
} from "./private-uploads";

/**
 * The hole these cover: `/api/uploads/<key>` served the whole bucket to anybody
 * who asked, and the legacy keys are short enough to guess — 311 of the 320
 * pick-up signatures in `attendances.in_file_name` are names like
 * `6801ea3d554f5.png`. The rule has to catch every spelling of the same file
 * while leaving the open folders open, because an avatar or a gift-card picture
 * that needs a session is a portal and an app with no pictures in them.
 */
describe("isPrivateUploadPath", () => {
  it("gates a day's pick-up signature", () => {
    expect(
      isPrivateUploadPath("storage/attendance/2026-08-25/John123/in_sign.png"),
    ).toBe(true);
  });

  it("gates an incident signature", () => {
    expect(isPrivateUploadPath("storage/incidents/37/6a1d7e314fd95.png")).toBe(
      true,
    );
  });

  it("gates the same file under every root the resolver accepts", () => {
    for (const spelling of [
      "attendance/6801ea3d554f5.png",
      "uploads/attendance/6801ea3d554f5.png",
      "storage/attendance/6801ea3d554f5.png",
      "public/uploads/attendance/6801ea3d554f5.png",
      "storage/app/storage/attendance/6801ea3d554f5.png",
      "/storage/attendance//6801ea3d554f5.png",
    ]) {
      expect(isPrivateUploadPath(spelling), spelling).toBe(true);
    }
  });

  it("gates a path that walks back into a private folder", () => {
    /* The disk fallback joins the segments with `path.join`, so this reads the
       attendance file while looking like a picture to a prefix test. */
    expect(
      isPrivateUploadPath("storage/images/../attendance/6801ea3d554f5.png"),
    ).toBe(true);
    expect(isPrivateUploadPath("storage/%2e%2e/incidents/37/sign.png")).toBe(
      true,
    );
  });

  it("gates a private folder whatever its case", () => {
    /* The bucket is case-sensitive; a developer's macOS disk is not. */
    expect(isPrivateUploadPath("storage/Attendance/in_sign.png")).toBe(true);
    expect(isPrivateUploadPath("Storage/INCIDENTS/37/sign.png")).toBe(true);
  });

  it("leaves avatars open, which is what keeps the app and the portal drawing", () => {
    expect(isPrivateUploadPath("storage/images/1740-ab12.jpg")).toBe(false);
    expect(isPrivateUploadPath("storage/images/users/128.jpg")).toBe(false);
  });

  it("leaves an incident's photo open, unlike its signatures", () => {
    /* `storage/images/incident/` is a picture of what happened and is read by
       the app with no credentials; the signatures below it are not. */
    expect(isPrivateUploadPath("storage/images/incident/1740-pic.jpg")).toBe(
      false,
    );
  });

  it("leaves the folders the app reads without a token open", () => {
    for (const open of [
      "storage/file/documents/enrollment.pdf",
      "storage/file/message/chat_file.jpg",
      "storage/file/progress_report.pdf",
      "storage/file/resumes/1740-ab12.pdf",
      "storage/files/test.pdf",
      "storage/media/file/Bhawyanoor899/100065.jpg",
    ]) {
      expect(isPrivateUploadPath(open), open).toBe(false);
    }
  });

  it("answers no for nothing at all", () => {
    expect(isPrivateUploadPath(null)).toBe(false);
    expect(isPrivateUploadPath(undefined)).toBe(false);
    expect(isPrivateUploadPath("")).toBe(false);
    /* Only roots and no folder: there is nothing here to refuse. */
    expect(isPrivateUploadPath("storage/uploads/")).toBe(false);
  });
});

describe("incidentIdFromUploadPath", () => {
  it("reads the report off the key", () => {
    expect(
      incidentIdFromUploadPath("storage/incidents/37/6a1d7e314fd95.png"),
    ).toBe(37);
    expect(incidentIdFromUploadPath("incidents/8/admin_sign.png")).toBe(8);
    expect(
      incidentIdFromUploadPath("storage/app/storage/incidents/142/sign.png"),
    ).toBe(142);
  });

  it("has no answer for a legacy key with no id in it", () => {
    /* An old bare name the resolver dropped into the folder. The caller falls
       back to its weaker rule — signed in — rather than guessing a report. */
    expect(
      incidentIdFromUploadPath("storage/incidents/6a1d7e314fd95.png"),
    ).toBe(null);
  });

  it("has no answer for the folder itself", () => {
    expect(incidentIdFromUploadPath("storage/incidents/37")).toBe(null);
    expect(incidentIdFromUploadPath("storage/incidents")).toBe(null);
  });

  it("has no answer for a file outside the incident folders", () => {
    expect(incidentIdFromUploadPath("storage/attendance/37/in_sign.png")).toBe(
      null,
    );
    expect(incidentIdFromUploadPath("storage/images/1740-ab12.jpg")).toBe(null);
    expect(incidentIdFromUploadPath(null)).toBe(null);
  });
});
