import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ClipCard } from "./ClipCard";
import type { SongClipDto } from "@/lib/api";

const baseClip = (overrides: Partial<SongClipDto> = {}): SongClipDto => ({
  id: "c1",
  songId: "song1",
  sectionIndex: 0,
  description: "Opening",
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

function renderClip(clip: SongClipDto, props: Partial<React.ComponentProps<typeof ClipCard>> = {}) {
  const handlers = {
    onMove: vi.fn(),
    onUpdate: vi.fn(),
    onDelete: vi.fn(),
    onGenerateImage: vi.fn(),
    onGenerateVideo: vi.fn(),
    onMediaError: vi.fn(),
  };
  render(
    <ClipCard
      clip={clip}
      genState={undefined}
      canMoveUp={false}
      canMoveDown={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe("ClipCard editing controls", () => {
  it("disables both reorder buttons for a single clip", () => {
    renderClip(baseClip());
    expect(screen.getByRole("button", { name: "Move clip up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move clip down" })).toBeDisabled();
  });

  it("reports move direction when a reorder button is used", async () => {
    const user = userEvent.setup();
    const handlers = renderClip(baseClip(), { canMoveUp: true });
    await user.click(screen.getByRole("button", { name: "Move clip up" }));
    expect(handlers.onMove).toHaveBeenCalledWith("up");
  });

  it("commits start time on blur", async () => {
    const user = userEvent.setup();
    const handlers = renderClip(baseClip());
    const input = screen.getByLabelText("Clip start time (seconds)");
    await user.type(input, "7");
    await user.tab();
    expect(handlers.onUpdate).toHaveBeenCalledWith({ startSeconds: 7 });
  });

  it("clears timing back to auto when the field is emptied", async () => {
    const user = userEvent.setup();
    const handlers = renderClip(baseClip({ startSeconds: 5 }));
    const input = screen.getByLabelText("Clip start time (seconds)");
    await user.clear(input);
    await user.tab();
    expect(handlers.onUpdate).toHaveBeenCalledWith({ startSeconds: null });
  });

  it("reverts invalid timing input without firing a mutation", async () => {
    const user = userEvent.setup();
    const handlers = renderClip(baseClip());
    const input = screen.getByLabelText("Clip start time (seconds)");
    await user.type(input, "-3");
    await user.tab();
    expect(handlers.onUpdate).not.toHaveBeenCalled();
    expect(input).toHaveValue(null);
  });

  it("commits the selected transition", async () => {
    const user = userEvent.setup();
    const handlers = renderClip(baseClip());
    await user.selectOptions(screen.getByLabelText("Clip transition"), "fade");
    expect(handlers.onUpdate).toHaveBeenCalledWith({ transition: "fade" });
  });

  it("offers an asset picker when multiple videos exist and toggles selection", async () => {
    const user = userEvent.setup();
    const clip = baseClip({
      videos: [
        { id: "vid-old", url: "u1", position: 0, mimeType: "video/mp4", sizeBytes: 1, durationSeconds: 5, createdAt: "t" },
        { id: "vid-new", url: "u2", position: 1, mimeType: "video/mp4", sizeBytes: 1, durationSeconds: 5, createdAt: "t" },
      ],
    });
    const handlers = renderClip(clip);

    // Chips are sorted newest-first: V1 = vid-new, V2 = vid-old.
    await user.click(screen.getByRole("button", { name: "V2" }));
    expect(handlers.onUpdate).toHaveBeenCalledWith({ selectedVideoId: "vid-old" });
    expect(handlers.onUpdate).toHaveBeenCalledTimes(1);

    // Clicking the active chip reverts to auto. (Both renders stay mounted in
    // this test, so target the newest one.)
    const reRender = renderClip(baseClip({ ...clip, selectedVideoId: "vid-old" }));
    const toggleButtons = screen.getAllByRole("button", { name: "V2" });
    await user.click(toggleButtons[toggleButtons.length - 1]);
    expect(reRender.onUpdate).toHaveBeenCalledWith({ selectedVideoId: null });
  });

  it("hides the asset picker when only one video exists", () => {
    renderClip(
      baseClip({
        videos: [
          { id: "v1", url: "u1", position: 0, mimeType: "video/mp4", sizeBytes: 1, durationSeconds: 5, createdAt: "t" },
        ],
      }),
    );
    expect(screen.queryByLabelText("Select clip video")).not.toBeInTheDocument();
  });

  it("renders in simplified mode without timeline controls and with a Generate Scene Image button", () => {
    renderClip(baseClip(), { simplified: true });
    expect(screen.queryByLabelText("Clip start time (seconds)")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Clip duration (seconds)")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Clip transition")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate Scene Image" })).toBeInTheDocument();
  });
});
