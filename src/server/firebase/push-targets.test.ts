import { describe, expect, it } from "vitest";

import {
  chunk,
  isDeadTokenCode,
  isPayloadErrorCode,
  MULTICAST_LIMIT,
  webpushLink,
} from "./push-targets";

/**
 * The two rules that cost a school all of its devices.
 *
 * A bad message came back as `invalid-argument` against every token and the
 * sender read that as "every device is dead", so it deleted them; and a school
 * past five hundred devices got nothing at all, because the batch was refused
 * whole before anything left. Neither failure was visible — both ended in a log
 * line inside a job that reported success — so they are pinned here.
 */
describe("which failures kill a token", () => {
  it("prunes a token the platform says is unregistered", () => {
    expect(isDeadTokenCode("messaging/registration-token-not-registered")).toBe(
      true,
    );
    expect(isDeadTokenCode("messaging/invalid-registration-token")).toBe(true);
  });

  it("never prunes on a rejection of the message itself", () => {
    expect(isDeadTokenCode("messaging/invalid-argument")).toBe(false);
    expect(isDeadTokenCode("messaging/payload-size-limit-exceeded")).toBe(
      false,
    );
    expect(isPayloadErrorCode("messaging/invalid-argument")).toBe(true);
  });

  it("leaves a passing failure (a timeout, an outage) alone", () => {
    expect(isDeadTokenCode("messaging/server-unavailable")).toBe(false);
    expect(isPayloadErrorCode("messaging/server-unavailable")).toBe(false);
    expect(isDeadTokenCode(undefined)).toBe(false);
  });
});

describe("batching the devices", () => {
  it("keeps every batch within what FCM accepts", () => {
    const tokens = Array.from({ length: 1201 }, (_, i) => `t${i}`);
    const batches = chunk(tokens, MULTICAST_LIMIT);
    expect(batches).toHaveLength(3);
    expect(batches.every((b) => b.length <= MULTICAST_LIMIT)).toBe(true);
    expect(batches.at(-1)).toHaveLength(201);
  });

  it("sends every device exactly once, in order", () => {
    expect(chunk(["a", "b", "c", "d", "e"], 2)).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e"],
    ]);
  });

  it("has nothing to send for nobody", () => {
    expect(chunk([], 500)).toEqual([]);
  });
});

describe("the browser notification's link", () => {
  it("drops the legacy in-app path FCM would refuse the message over", () => {
    expect(webpushLink("/route/messages")).toBeNull();
    expect(webpushLink("route/SchoolCalendar")).toBeNull();
  });

  it("keeps a real URL", () => {
    expect(webpushLink("https://portal.example.com/notifications")).toBe(
      "https://portal.example.com/notifications",
    );
  });

  it("has no link when there is no url", () => {
    expect(webpushLink("")).toBeNull();
    expect(webpushLink(null)).toBeNull();
  });
});
