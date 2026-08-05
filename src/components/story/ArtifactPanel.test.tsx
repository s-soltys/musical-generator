import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArtifactPanel } from "./ArtifactPanel";
import type { StorySongDto } from "@/lib/api";

// Plain <a> instead of Next Link — jsdom-friendly and gives us real hrefs.
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/StorySongsPanel", () => ({
  StorySongsPanel: () => <div data-testid="songs-panel" />,
}));
vi.mock("@/components/story/StoryTab", () => ({
  StoryTab: () => <div data-testid="story-tab" />,
}));
vi.mock("@/components/story/AssetsTab", () => ({
  AssetsTab: () => <div data-testid="assets-tab" />,
}));

function song(overrides: Partial<StorySongDto> = {}): StorySongDto {
  return {
    id: "song-1",
    storyId: "story-1",
    name: "Neon Skies",
    source: "generated",
    url: "https://media.example/song-1.mp3",
    mimeType: "audio/mpeg",
    sizeBytes: 1024,
    lengthSeconds: 60,
    lyrics: null,
    model: "lyria",
    transcript: null,
    subtitles: null,
    sections: null,
    costUsd: "0.02",
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function renderPanel(songs: StorySongDto[], selectedSongId?: string | null) {
  return render(
    <ArtifactPanel
      worldId="world-1"
      storyId="story-1"
      story={{
        name: "My Story",
        description: "",
        characterIds: [],
        locationIds: [],
        lengthSeconds: 60,
        lyrics: "",
        selectedSongId: selectedSongId ?? null,
      }}
      characters={[]}
      locations={[]}
      versions={[]}
      songs={songs}
      moodImages={[]}
      onStoryUpdate={() => {}}
      saveState="idle"
    />,
  );
}

describe("ArtifactPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("links the featured song card to that song's storyboard", () => {
    renderPanel([song()]);
    const link = screen.getByRole("link", { name: /open storyboard/i });
    expect(link.getAttribute("href")).toBe(
      "/worlds/world-1/stories/story-1/songs/song-1/storyboard",
    );
  });

  it("uses the selected song as featured, falling back to the newest non-archived", () => {
    renderPanel([song({ id: "song-1" }), song({ id: "song-2", name: "Older" })], "song-2");
    // Featured card shows the selected song and links to its storyboard.
    expect(screen.getByText("Older")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open storyboard/i }).getAttribute("href")).toBe(
      "/worlds/world-1/stories/story-1/songs/song-2/storyboard",
    );
  });

  it("skips archived songs when picking the featured song", () => {
    renderPanel([song({ id: "song-1" }), song({ id: "song-2", name: "Archived One", archived: true })]);
    // The card should feature song-1 (newest non-archived), not the archived one.
    expect(screen.getByText("Neon Skies")).toBeInTheDocument();
    expect(screen.queryByText("Archived One")).not.toBeInTheDocument();
  });

  it("renders no featured card and no storyboard link without non-archived songs", () => {
    renderPanel([song({ archived: true })]);
    expect(screen.queryByRole("link", { name: /open storyboard/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("audio")).not.toBeInTheDocument();
  });

  it("exposes tabs with tablist/tab semantics and switches panels", async () => {
    const user = userEvent.setup();
    renderPanel([song()]);

    const tablist = screen.getByRole("tablist", { name: /story workspace sections/i });
    expect(tablist).toBeInTheDocument();

    const storyTab = screen.getByRole("tab", { name: /story & lyrics/i });
    const songsTab = screen.getByRole("tab", { name: /songs/i });
    expect(storyTab.getAttribute("aria-selected")).toBe("true");
    expect(songsTab.getAttribute("aria-selected")).toBe("false");

    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe("artifact-tab-story");
    expect(screen.getByTestId("story-tab")).toBeInTheDocument();

    await user.click(songsTab);
    expect(songsTab.getAttribute("aria-selected")).toBe("true");
    expect(panel.getAttribute("aria-labelledby")).toBe("artifact-tab-songs");
    expect(screen.getByTestId("songs-panel")).toBeInTheDocument();
  });

  it("labels the featured song audio player for screen readers", () => {
    renderPanel([song()]);
    expect(document.querySelector("audio")).toHaveAttribute(
      "aria-label",
      "Play featured song Neon Skies",
    );
  });
});
