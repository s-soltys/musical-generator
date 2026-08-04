"use client";

import { useState, useEffect, useRef } from "react";
import { type SongClipDto } from "@/lib/api";
import { pickLatest } from "@/lib/utils";
import { Loader2, Trash2, Image as ImageIcon, Video, AlertCircle, RefreshCw, MoreVertical, Play } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ClipCardProps {
  clip: SongClipDto;
  genState: { type: "image" | "video"; status: "pending" | "success" | "error"; error?: string } | undefined;
  onUpdateDescription: (clipId: string, description: string) => void;
  onDelete: (clipId: string) => void;
  onGenerateImage: (clipId: string) => void;
  onGenerateVideo: (clipId: string) => void;
  onMediaError: () => void;
}

export function ClipCard({
  clip,
  genState,
  onUpdateDescription,
  onDelete,
  onGenerateImage,
  onGenerateVideo,
  onMediaError,
}: ClipCardProps) {
  const clipImage = pickLatest(clip.images ?? []);
  const clipVideo = pickLatest(clip.videos ?? []);

  const isGeneratingImg = genState?.type === "image" && genState.status === "pending";
  const isGeneratingVid = genState?.type === "video" && genState.status === "pending";
  const hasError = genState?.status === "error";
  const errorMsg = genState?.error;

  const [description, setDescription] = useState(clip.description);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Intentional reset of a controlled textarea when the server clip changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDescription(clip.description);
    setIsVideoOpen(false);
  }, [clip.description]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [isMenuOpen]);

  return (
    <div className="group flex flex-col gap-2 rounded-lg bg-[var(--color-surface)]/40 p-2.5 text-[10px] border border-[var(--color-border)]/20 hover:border-[var(--color-accent)]/30 hover:bg-[var(--color-surface-2)]/10 transition-all duration-300">
      <div className="flex items-start gap-2">
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== clip.description) {
              onUpdateDescription(clip.id, description);
            }
          }}
          placeholder="Clip description..."
          className="flex-1 bg-transparent leading-relaxed text-[var(--color-muted)] focus:text-[var(--color-fg)] focus:outline-none resize-none min-h-[40px] transition-colors"
          rows={2}
          aria-label="Clip description"
        />
      </div>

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
                    onClick={() => { setIsMenuOpen(false); onGenerateVideo(clip.id); }}
                  >
                    <Video className="mr-1 h-3 w-3" />
                    {clipVideo ? "Regen Video" : "Generate Video"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 w-full justify-start px-2 font-mono text-[9px] uppercase tracking-wider"
                  onClick={() => { setIsMenuOpen(false); onGenerateImage(clip.id); }}
                >
                  <ImageIcon className="mr-1 h-3 w-3" />
                  {clipImage ? "Regen Image" : "Generate Image"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 w-full justify-start px-2 font-mono text-[9px] uppercase tracking-wider text-[var(--color-danger)]"
                  onClick={() => { setIsMenuOpen(false); onDelete(clip.id); }}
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
            <Button
              size="sm"
              variant="secondary"
              className="h-8 w-full text-[9px] font-mono uppercase tracking-wider bg-[var(--color-surface)]/80 hover:bg-[var(--color-surface)] border border-[var(--color-border)]/40 text-[var(--color-fg)]"
              onClick={() => onGenerateImage(clip.id)}
              aria-label="Generate image"
            >
              <ImageIcon className="h-3 w-3 mr-1.5" />
              Generate Image
            </Button>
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
                  onGenerateImage(clip.id);
                } else {
                  onGenerateVideo(clip.id);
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
