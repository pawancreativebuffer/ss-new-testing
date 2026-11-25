import { describe, expect, it } from "vitest";

import { postMediaKey } from "./post-media-key";

describe("postMediaKey", () => {
  it("keeps the path of a link into our own bucket and drops the signature", () => {
    expect(
      postMediaKey(
        "https://superschool-1643.s3.us-east-2.amazonaws.com/storage/media/a.mp4?X-Amz-Signature=dead",
        "a.mp4",
      ),
    ).toBe("storage/media/a.mp4");
  });

  it("reads a key out of the old host's own address", () => {
    expect(
      postMediaKey(
        "https://superschool.org/school-management-dev/storage/media/file/Vaishali941/clip.mp4",
        "clip.mp4",
      ),
    ).toBe("storage/media/file/Vaishali941/clip.mp4");
  });

  it("undoes the encoding a stored link carries", () => {
    expect(
      postMediaKey(
        "https://superschool.org/school-management-dev/storage/media/file/V941/Screen%20Recording.mp4",
        "Screen Recording.mp4",
      ),
    ).toBe("storage/media/file/V941/Screen Recording.mp4");
  });

  it("passes a genuinely foreign link through untouched", () => {
    expect(postMediaKey("https://example.com/cat.jpg", "cat.jpg")).toBeNull();
  });

  it("joins the legacy folder and filename", () => {
    expect(postMediaKey("storage/media/file/V941/", "clip.mp4")).toBe(
      "storage/media/file/V941/clip.mp4",
    );
  });

  it("uses the name alone when there is no folder", () => {
    expect(postMediaKey(null, "clip.mp4")).toBe("clip.mp4");
    expect(postMediaKey(null, null)).toBeNull();
  });
});
