import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { StoryboardPreview } from "./StoryboardPreview";
import type { SongSectionDto, SongClipDto } from "@/lib/api";

const section = (overrides: Partial<SongSectionDto> = {}): SongSectionDto => ({
  startSeconds: 0,
  endSeconds: 30,
  description: "block",
  mood: "x",
  characters: "",
  scenes: "",
  ...overrides,
});

const clip = (overrides: Partial<SongClipDto> = {}): SongClipDto => ({
  id: "c1",
  songId: "song1",
  sectionIndex: 0,
  description: "Clip",
  position: 0,
  startSeconds: null,
  durationSeconds: null,
  transition: null,
  selectedVideoId: null,
  selectedImageId: null,
  images: [],
  videos: [],
  ...overrides,
});

const image = (id: string, url: string) => ({ id, url, position: 0 });

function renderPreview(time: number, sections: SongSectionDto[], clips: SongClipDto[]) {
  cleanup();
  render(
    <StoryboardPreview
      currentTime={time}
      durationSeconds={30}
      sections={sections}
      clips={clips}
      activeSubtitle={undefined}
    />,
  );
  return screen.getByAltText("Active storyboard clip")?.getAttribute("src");
}

describe("StoryboardPreview clip timing", () => {
  it("interpolates evenly across the section when no clip has explicit timing", () => {
    const clips = [
      clip({ id: "a", position: 0, images: [image("i1", "img-a")] }),
      clip({ id: "b", position: 1, images: [image("i2", "img-b")] }),
    ];
    expect(renderPreview(2, [section()], clips)).toBe("img-a");
    expect(renderPreview(16, [section()], clips)).toBe("img-b");
  });

  it("uses explicit starts as windows when all clips have them (null durations)", () => {
    // Windows: [0,10) -> a, [10,20) -> b, [20,30) -> c. A playhead at 5s must
    // show clip a — NOT the last clip (regression: zero-width windows).
    const clips = [
      clip({ id: "a", position: 0, startSeconds: 0, images: [image("i1", "img-a")] }),
      clip({ id: "b", position: 1, startSeconds: 10, images: [image("i2", "img-b")] }),
      clip({ id: "c", position: 2, startSeconds: 20, images: [image("i3", "img-c")] }),
    ];
    expect(renderPreview(5, [section()], clips)).toBe("img-a");
    expect(renderPreview(15, [section()], clips)).toBe("img-b");
    expect(renderPreview(25, [section()], clips)).toBe("img-c");
  });

  it("narrows explicit windows by duration when set", () => {
    const clips = [
      clip({ id: "a", position: 0, startSeconds: 0, durationSeconds: 5, images: [image("i1", "img-a")] }),
      clip({ id: "b", position: 1, startSeconds: 5, images: [image("i2", "img-b")] }),
    ];
    // a's window is [0,5) despite the next start being at 5.
    expect(renderPreview(3, [section()], clips)).toBe("img-a");
    expect(renderPreview(6, [section()], clips)).toBe("img-b");
  });

  it("holds the first clip before the first explicit start", () => {
    const clips = [
      clip({ id: "a", position: 0, startSeconds: 10, images: [image("i1", "img-a")] }),
      clip({ id: "b", position: 1, startSeconds: 20, images: [image("i2", "img-b")] }),
    ];
    expect(renderPreview(2, [section()], clips)).toBe("img-a");
  });
});
