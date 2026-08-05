"use client";

import { useState, useEffect, useRef } from "react";
import { type SongClipDto, type ClipUpdatePatch } from "@/lib/api";
import { selectClipMedia } from "@/lib/utils";
import { Loader2, Trash2, Image as ImageIcon, Video, AlertCircle, RefreshCw, MoreVertical, Play, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ClipCardProps {
  clip: SongClipDto;
  genState: { type: "image" | "video"; status: "pending" | "success" | "error"; error?: string } | undefined;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  onUpdate: (patch: ClipUpdatePatch) => void;
  onDelete: () => void;
  onGenerateImage: () => void;
  onGenerateVideo: () => void;
  onMediaError: () => void;
  simplified?: boolean;
}

export function ClipCard({
  clip,
  genState,
  canMoveUp,
  canMoveDown,
  onMove,
  onUpdate,
  onDelete,
  onGenerateImage,
  onGenerateVideo,
  onMediaError,
  simplified = false,
}: ClipCardProps) {
  // Mirrors the ZIP export's asset hierarchy (selected > newest video > newest image).
  const { video: clipVideo, image: clipImage } = selectClipMedia(clip);

  const isGeneratingImg = genState?.type === "image" && genState.status === "pending";
  const isGeneratingVid = genState?.type === "video" && genState.status === "pending";
  const hasError = genState?.status === "error";
  const errorMsg = genState?.error;

  const [description, setDescription] = useState(clip.description);
  const [startSeconds, setStartSeconds] = useState(clip.startSeconds == null ? "" : String(clip.startSeconds));
  const [durationSeconds, setDurationSeconds] = useState(clip.durationSeconds == null ? "" : String(clip.durationSeconds));
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Intentional reset of controlled fields when the server clip changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDescription(clip.description);
    setStartSeconds(clip.startSeconds == null ? "" : String(clip.startSeconds));
    setDurationSeconds(clip.durationSeconds == null ? "" : String(clip.durationSeconds));
    setIsVideoOpen(false);
  }, [clip.description, clip.startSeconds, clip.durationSeconds]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [isMenuOpen]);

  /** Commit a numeric timeline field on blur; empty = auto (null), invalid = revert. */
  const commitNumber = (field: "startSeconds" | "durationSeconds", raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      if (clip[field] !== null) onUpdate({ [field]: null });
      return;
    }
    const value = Number(trimmed);
    const invalid = !Number.isFinite(value) || value < 0 || (field === "durationSeconds" && value < 1);
    if (invalid) {
      if (field === "startSeconds") {
        setStartSeconds(clip.startSeconds == null ? "" : String(clip.startSeconds));
      } else {
        setDurationSeconds(clip.durationSeconds == null ? "" : String(clip.durationSeconds));
      }
      return;
    }
    const rounded = Math.round(value);
    if (clip[field] !== rounded) onUpdate({ [field]: rounded });
  };

  const videos = [...(clip.videos ?? [])].sort((a, b) => b.position - a.position);
  const images = [...(clip.images ?? [])].sort((a, b) => b.position - a.position);

  const assetChip = (
    active: boolean,
    label: string,
    title: string,
    onClick: () => void,
  ) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      title={title}
      className={`h-5 min-w-5 px-1 rounded text-[9px] font-mono font-semibold uppercase transition-colors cursor-pointer ${
        active
          ? "bg-[var(--color-accent)] text-[var(--color-accent-fg)]"
          : "bg-[var(--color-surface-2)]/60 text-[var(--color-muted)] hover:text-[var(--color-fg)] border border-[var(--color-border)]/30"
      }`}
      aria-pressed={active}
    >
      {label}
    </button>
  );

  return (
    <div className="group flex flex-col gap-2 rounded-lg bg-[var(--color-surface)]/40 p-2.5 text-[10px] border border-[var(--color-border)]/20 hover:border-[var(--color-accent)]/30 hover:bg-[var(--color-surface-2)]/10 transition-all duration-300">
      <div className="flex items-start gap-1.5">
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== clip.description) {
              onUpdate({ description });
            }
          }}
          placeholder="Clip description..."
          className="flex-1 bg-transparent leading-relaxed text-[var(--color-muted)] focus:text-[var(--color-fg)] focus:outline-none resize-none min-h-[40px] transition-colors"
          rows={2}
          aria-label="Clip description"
        />
        {/* Reorder controls */}
        <div className="flex flex-col gap-0.5 shrink-0 pt-0.5" aria-label="Reorder clip">
          <button
            type="button"
            onClick={() => onMove("up")}
            disabled={!canMoveUp}
            aria-label="Move clip up"
            title="Move clip earlier"
            className="rounded p-0.5 text-[var(--color-muted)] hover:text-[var(--color-accent)] disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMove("down")}
            disabled={!canMoveDown}
            aria-label="Move clip down"
            title="Move clip later"
            className="rounded p-0.5 text-[var(--color-muted)] hover:text-[var(--color-accent)] disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Timeline editing row: timing + transition (hidden in simplified mode) */}
      {!simplified && (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--color-border)]/10 pt-1.5">
        <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-widest text-[var(--color-muted)]">
          Start
          <input
            type="number"
            min={0}
            value={startSeconds}
            onChange={(e) => setStartSeconds(e.target.value)}
            onBlur={() => commitNumber("startSeconds", startSeconds)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            placeholder="auto"
            aria-label="Clip start time (seconds)"
            className="w-12 bg-[var(--color-surface-2)]/40 rounded border border-[var(--color-border)]/25 px-1 py-0.5 text-[10px] font-mono text-[var(--color-fg)] placeholder-[var(--color-muted)]/40 focus:outline-none focus:border-[var(--color-accent)]/50 transition-colors"
          />
          s
        </label>
        <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-widest text-[var(--color-muted)]">
          Dur
          <input
            type="number"
            min={1}
            value={durationSeconds}
            onChange={(e) => setDurationSeconds(e.target.value)}
            onBlur={() => commitNumber("durationSeconds", durationSeconds)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            placeholder="auto"
            aria-label="Clip duration (seconds)"
            className="w-12 bg-[var(--color-surface-2)]/40 rounded border border-[var(--color-border)]/25 px-1 py-0.5 text-[10px] font-mono text-[var(--color-fg)] placeholder-[var(--color-muted)]/40 focus:outline-none focus:border-[var(--color-accent)]/50 transition-colors"
          />
          s
        </label>
        <label className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-widest text-[var(--color-muted)]">
          Transition
          <select
            value={clip.transition ?? ""}
            onChange={(e) => onUpdate({ transition: e.target.value === "" ? null : (e.target.value as "cut" | "fade" | "dissolve") })}
            aria-label="Clip transition"
            className="bg-[var(--color-surface-2)]/40 rounded border border-[var(--color-border)]/25 px-1 py-0.5 text-[10px] font-mono text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]/50 cursor-pointer transition-colors"
          >
            <option value="">None</option>
            <option value="cut">Cut</option>
            <option value="fade">Fade</option>
            <option value="dissolve">Dissolve</option>
          </select>
        </label>
      </div>
      )}

      {/* Asset selection: pick which generated video/image is the active one (hidden in simplified mode) */}
      {!simplified && videos.length > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap border-t border-[var(--color-border)]/10 pt-1.5" aria-label="Select clip video">
          <span className="font-mono text-[8px] uppercase tracking-widest text-[var(--color-muted)]">Video</span>
          {assetChip(clip.selectedVideoId == null, "Auto", "Use newest video automatically", () => onUpdate({ selectedVideoId: null }))}
          {videos.map((video, i) =>
            assetChip(
              clip.selectedVideoId === video.id,
              `V${i + 1}`,
              clip.selectedVideoId === video.id
                ? "Selected — click to revert to Auto"
                : `Video ${i + 1} (${video.durationSeconds ?? "?"}s)`,
              () => onUpdate({ selectedVideoId: clip.selectedVideoId === video.id ? null : video.id }),
            ),
          )}
        </div>
      )}
      {!simplified && images.length > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap border-t border-[var(--color-border)]/10 pt-1.5" aria-label="Select clip image">
          <span className="font-mono text-[8px] uppercase tracking-widest text-[var(--color-muted)]">Image</span>
          {assetChip(clip.selectedImageId == null, "Auto", "Use newest image automatically", () => onUpdate({ selectedImageId: null }))}
          {images.map((image, i) =>
            assetChip(
              clip.selectedImageId === image.id,
              `I${i + 1}`,
              clip.selectedImageId === image.id
                ? "Selected — click to revert to Auto"
                : `Image ${i + 1}`,
              () => onUpdate({ selectedImageId: clip.selectedImageId === image.id ? null : image.id }),
            ),
          )}
        </div>
      )}

      <div className="relative aspect-video w-full overflow-hidden rounded bg-black/50 shadow-sm border border-[var(--color-border)]/25">
        {/* Render Media */}
        {clipVideo && isVideoOpen ? (
          <video
            key={clipVideo.url}
            src={clipVideo.url}
            controls
            preload="metadata"
            playsInline
            className="absolute inset-0 h-full w-full object-cover"
            onError={onMediaError}
          />
        ) : clipImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={clipImage.url}
            alt="Clip scene"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-105 duration-700"
            onError={onMediaError}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <ImageIcon className="h-5 w-5 text-[var(--color-muted)]/50 mb-1" />
            <p className="text-[9px] text-[var(--color-muted)]/70">No image generated yet</p>
          </div>
        )}

        {clipVideo && !isVideoOpen && !isGeneratingImg && !isGeneratingVid && !hasError && (
          <button
            type="button"
            onClick={() => setIsVideoOpen(true)}
            className="absolute inset-0 z-[1] flex items-center justify-center bg-black/10 transition-colors hover:bg-black/25"
            aria-label="Play clip video"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white shadow-lg ring-1 ring-white/30">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </button>
        )}

        {clipImage && clipVideo && !isVideoOpen && (
          <div className="pointer-events-none absolute bottom-1.5 left-1.5 z-[2] rounded bg-black/70 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider text-white/90">
            Image + Video
          </div>
        )}
        {clipImage && !clipVideo && (
          <div className="pointer-events-none absolute bottom-1.5 left-1.5 z-[2] rounded bg-black/60 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider text-white/80">
            Image
          </div>
        )}

        {/* Compact actions menu */}
        {!isGeneratingImg && !isGeneratingVid && !hasError && (
          <div ref={menuRef} className="absolute right-1.5 top-1.5 z-10">
            <button
              type="button"
              onClick={() => setIsMenuOpen((open) => !open)}
              className="rounded-md bg-black/70 p-1.5 text-white/80 backdrop-blur hover:bg-black/90 hover:text-white"
              aria-label="Clip actions"
              aria-expanded={isMenuOpen}
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {isMenuOpen && (
              <div className="absolute right-0 mt-1 min-w-36 overflow-hidden rounded-md border border-white/10 bg-[var(--color-surface)]/95 p-1 shadow-xl backdrop-blur">
                {clipImage && (
                  <Button
                    size="sm"
                    className="h-7 w-full justify-start px-2 font-mono text-[9px] uppercase tracking-wider"
                    onClick={() => { setIsMenuOpen(false); onGenerateVideo(); }}
                  >
                    <Video className="mr-1 h-3 w-3" />
                    {clipVideo ? "Regen Video" : "Generate Video"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 w-full justify-start px-2 font-mono text-[9px] uppercase tracking-wider"
                  onClick={() => { setIsMenuOpen(false); onGenerateImage(); }}
                >
                  <ImageIcon className="mr-1 h-3 w-3" />
                  {clipImage ? "Regen Image" : "Generate Image"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 w-full justify-start px-2 font-mono text-[9px] uppercase tracking-wider text-[var(--color-danger)]"
                  onClick={() => { setIsMenuOpen(false); onDelete(); }}
                >
                  <Trash2 className="mr-1 h-3 w-3" /> Delete Clip
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Generate Image Initial Button (when no media exists and not loading) */}
        {!clipImage && !isGeneratingImg && !hasError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 p-2">
            {simplified ? (
              <button
                type="button"
                onClick={() => onGenerateImage()}
                aria-label="Generate Scene Image"
                className="rounded-full border border-[var(--color-border)]/30 bg-[var(--color-surface)]/40 px-4 py-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--color-muted)] hover:text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]/40 transition-colors cursor-pointer"
              >
                Generate Scene Image
              </button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="h-8 w-full text-[9px] font-mono uppercase tracking-wider bg-[var(--color-surface)]/80 hover:bg-[var(--color-surface)] border border-[var(--color-border)]/40 text-[var(--color-fg)]"
                onClick={() => onGenerateImage()}
                aria-label="Generate image"
              >
                <ImageIcon className="h-3 w-3 mr-1.5" />
                Generate Image
              </Button>
            )}
          </div>
        )}

        {/* Loading Overlay */}
        {(isGeneratingImg || isGeneratingVid) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/80 backdrop-blur-[2px] animate-in fade-in duration-300">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-accent)]" />
            <p className="font-mono text-[9px] uppercase tracking-widest text-[var(--color-fg)]">
              {isGeneratingImg ? "Generating Image..." : "Generating Video..."}
            </p>
          </div>
        )}

        {/* Error Overlay */}
        {hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-3 bg-black/85 backdrop-blur-[1px] animate-in fade-in duration-300">
            <AlertCircle className="h-4.5 w-4.5 text-[var(--color-danger)] mb-1" />
            <p className="text-[9px] text-[var(--color-danger)] font-medium text-center line-clamp-2 px-1 mb-1.5 leading-snug">
              {errorMsg || "Generation failed"}
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="h-6 px-2 text-[8px] font-mono uppercase tracking-widest bg-white/10 hover:bg-white/20 border-transparent text-white"
              onClick={() => {
                if (genState?.type === "image") {
                  onGenerateImage();
                } else {
                  onGenerateVideo();
                }
              }}
              aria-label="Retry generation"
            >
              <RefreshCw className="h-2 w-2 mr-1" />
              Retry
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
