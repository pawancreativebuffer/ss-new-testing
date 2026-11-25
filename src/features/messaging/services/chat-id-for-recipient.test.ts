import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * The bug this covers: the office wrote to a teacher in their staff chat, and
 * the notification sent the teacher to `admin:2` — their other, empty chat
 * with the office — so tapping it opened "No messages yet".
 */
describe("chatIdForRecipient", async () => {
  const { chatIdForRecipient } = await import("./chat-thread.service");
  const office = { id: 2, role: 5 } as never;
  const teacher = { id: 777, role: 2 } as never;
  const resolved = { docId: "doc" } as never;

  it("names a staff chat as a staff chat, whoever writes", () => {
    expect(
      chatIdForRecipient({ kind: "staff", id: "777" }, resolved, office),
    ).toBe("staff:2");
  });

  it("names an admin chat as an admin chat", () => {
    expect(
      chatIdForRecipient({ kind: "admin", id: "2" }, resolved, teacher),
    ).toBe("admin:777");
  });
});
