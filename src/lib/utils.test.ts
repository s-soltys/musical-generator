import { describe, it, expect } from "vitest";
import { selectClipMedia } from "./utils";

const video = (id: string, position: number) => ({ id, position });
const image = (id: string, position: number) => ({ id, position });

describe("selectClipMedia", () => {
  it("prefers the explicitly selected video over the newest one", () => {
    const clip = {
      videos: [video("v-old", 0), video("v-new", 5)],
      images: [],
      selectedVideoId: "v-old",
      selectedImageId: null,
    };
    expect(selectClipMedia(clip).video?.id).toBe("v-old");
  });

  it("prefers the explicitly selected image before falling back to the newest video", () => {
    const clip = {
      videos: [video("v1", 0)],
      images: [image("i-old", 0), image("i-new", 5)],
      selectedVideoId: null,
      selectedImageId: "i-old",
    };
    expect(selectClipMedia(clip).image?.id).toBe("i-old");
    expect(selectClipMedia(clip).video).toBeNull();
  });

  it("falls back to the newest video, then newest image", () => {
    const withVideo = { videos: [video("v1", 0), video("v2", 3)], images: [], selectedVideoId: null, selectedImageId: null };
    expect(selectClipMedia(withVideo).video?.id).toBe("v2");

    const withImage = { videos: [], images: [image("i1", 0), image("i2", 4)], selectedVideoId: null, selectedImageId: null };
    expect(selectClipMedia(withImage).image?.id).toBe("i2");
  });

  it("falls back to the newest asset when a selection no longer exists", () => {
    const clip = {
      videos: [video("v1", 0), video("v2", 2)],
      images: [],
      selectedVideoId: "v-missing",
      selectedImageId: null,
    };
    expect(selectClipMedia(clip).video?.id).toBe("v2");
  });

  it("returns nulls for an asset-less clip", () => {
    expect(selectClipMedia({ videos: [], images: [] })).toEqual({ video: null, image: null });
  });
});
