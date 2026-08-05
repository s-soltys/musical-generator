import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoryWorkshop } from "./StoryWorkshop";
import type { StoryDto, StorySongDto } from "@/lib/api";

const { apiGetMock } = vi.hoisted(() => ({ apiGetMock: vi.fn() }));

vi.mock("@/lib/api", () => ({
  api: {
    get: apiGetMock,
    post: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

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

vi.mock("@/components/story/ConversationThread", () => ({
  ConversationThread: () => <div data-testid="thread" />,
}));
vi.mock("@/components/story/ChatInput", () => ({
  ChatInput: () => <div data-testid="chat-input" />,
}));
vi.mock("@/components/story/ArtifactPanel", () => ({
  ArtifactPanel: () => <div data-testid="artifact-panel" />,
}));

const storyDto: StoryDto = {
  id: "story-1",
  worldId: "world-1",
  name: "My Test Story",
  description: "",
  lengthSeconds: 60,
  lyrics: "",
  characterIds: [],
  locationIds: [],
  selectedSongId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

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

function renderWorkshop() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <StoryWorkshop worldId="world-1" storyId="story-1" />
    </QueryClientProvider>,
  );
}

/** Install the api.get mock *before* rendering so queries pick it up. */
function setupApi({
  songs = [song()],
  failStoryDetail = false,
}: { songs?: StorySongDto[]; failStoryDetail?: boolean } = {}) {
  apiGetMock.mockImplementation((url: string) => {
    if (url.endsWith("/characters")) return Promise.resolve([]);
    if (url.endsWith("/locations")) return Promise.resolve([]);
    if (url.endsWith("/lyrics/versions")) return Promise.resolve([]);
    if (url.endsWith("/messages")) return Promise.resolve([]);
    if (url.includes("/songs") && url.endsWith("/songs")) return Promise.resolve(songs);
    if (failStoryDetail && url.includes(`/stories/${storyDto.id}`) && !url.includes("/songs")) {
      return Promise.reject(Object.assign(new Error("Network error"), { status: 500 }));
    }
    return Promise.resolve(storyDto);
  });
}

describe("StoryWorkshop", () => {
  beforeEach(() => {
    apiGetMock.mockReset();
    setupApi({ failStoryDetail: true });
  });

  it("shows an error with Retry instead of loading forever when the story query fails, and recovers", async () => {
    const user = userEvent.setup();
    renderWorkshop();

    // Story detail rejects → alert with Retry (not an endless "Loading…").
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/could not load story/i)).toBeInTheDocument();

    // Retry now succeeds → the workshop renders the story header.
    setupApi();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(
      await screen.findByRole("heading", { name: "My Test Story" }),
    ).toBeInTheDocument();
  });

  it("links to the featured song's storyboard from the story header", async () => {
    setupApi();
    renderWorkshop();

    const link = await screen.findByRole("link", { name: /storyboard/i });
    expect(link.getAttribute("href")).toBe(
      "/worlds/world-1/stories/story-1/songs/song-1/storyboard",
    );
  });

  it("hides the header storyboard link when every song is archived", async () => {
    setupApi({ songs: [song({ archived: true })] });
    renderWorkshop();

    await screen.findByRole("heading", { name: "My Test Story" });
    expect(screen.queryByRole("link", { name: /storyboard/i })).not.toBeInTheDocument();
  });
});
