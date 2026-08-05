"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Clapperboard, Loader2, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";
import {
  api,
  type CharacterDto,
  type LocationDto,
  type StoryDto,
  type StoryLyricsVersionDto,
  type StorySongDto,
} from "@/lib/api";
import { queryKeys } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { ConversationThread } from "./ConversationThread";
import { ChatInput } from "./ChatInput";
import { ArtifactPanel } from "./ArtifactPanel";
import type { ConversationMessage, DevelopRequest, DevelopResponse, ExecuteToolRequest } from "./types";
// ─── Main Workshop ─────────────────────────────────────────────────────────

interface StoryWorkshopProps {
  worldId: string;
  storyId: string;
}

type SaveState = "idle" | "saving" | "saved" | "error" | "invalid" | "conflict";

export function StoryWorkshop({ worldId, storyId }: StoryWorkshopProps) {
  const router = useRouter();
  const qc = useQueryClient();

  // ── Queries ──────────────────────────────────────────────────────────────
  const storyQ = useQuery({
    queryKey: queryKeys.story.detail(storyId),
    queryFn: () => api.get<StoryDto>(`/api/worlds/${worldId}/stories/${storyId}`),
  });
  const charsQ = useQuery({
    queryKey: queryKeys.world.characters(worldId),
    queryFn: () => api.get<CharacterDto[]>(`/api/worlds/${worldId}/characters`),
  });
  const locsQ = useQuery({
    queryKey: queryKeys.world.locations(worldId),
    queryFn: () => api.get<LocationDto[]>(`/api/worlds/${worldId}/locations`),
  });
  const versionsQ = useQuery({
    queryKey: queryKeys.story.lyricsVersions(storyId),
    queryFn: () =>
      api.get<StoryLyricsVersionDto[]>(
        `/api/worlds/${worldId}/stories/${storyId}/lyrics/versions`,
      ),
  });
  const messagesQ = useQuery({
    queryKey: queryKeys.story.messages(storyId),
    queryFn: () =>
      api.get<ConversationMessage[]>(
        `/api/worlds/${worldId}/stories/${storyId}/messages`,
      ),
  });
  const songsQ = useQuery({
    queryKey: queryKeys.story.songs(storyId),
    queryFn: () =>
      api.get<StorySongDto[]>(`/api/worlds/${worldId}/stories/${storyId}/songs`),
  });

  // ── Local story state (mirrors DB, updated optimistically) ───────────────
  const [localStory, setLocalStory] = useState<StoryDto | null>(null);

  useEffect(() => {
    if (storyQ.data && !localStory) {
      // Hydrate the locally-editable story the first time server data arrives.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLocalStory(storyQ.data);
      lastSavedVersion.current = storyQ.data.updatedAt;
    }
  }, [storyQ.data, localStory]);

  // ── Conversation state ────────────────────────────────────────────────────
  const [selectedChips, setSelectedChips] = useState<Set<string>>(new Set());
  const [optimisticMessages, setOptimisticMessages] = useState<ConversationMessage[]>([]);
  
  const allMessages = [...(messagesQ.data || []), ...optimisticMessages];

  // ── Autosave ─────────────────────────────────────────────────────────────
  // Edits are merged into a pending map and flushed on a debounce, so rapid
  // successive edits never clobber each other (the old code only ever saved the
  // most recent diff). Each flush carries the story `updatedAt` the client last
  // saw as an optimistic-concurrency token; a 409 means another writer (another
  // tab, an AI tool) changed the story since, and the UI offers overwrite/reload.
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictServerVersion, setConflictServerVersion] = useState<string | null>(null);
  const saveTimer = useRef<number | null>(null);
  const pendingUpdates = useRef<Partial<StoryDto>>({});
  const saveInFlight = useRef(false);
  const lastSavedVersion = useRef<string | null>(null);

  // The debounced autosave flush reads/writes several refs and can't be
  // preserved; the manual useCallback is kept for stable identity.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const flushSave = useCallback(async () => {
    if (saveInFlight.current) return;
    const updates = pendingUpdates.current;
    if (Object.keys(updates).length === 0) {
      setSaveState((s) => (s === "saving" ? "idle" : s));
      return;
    }

    saveInFlight.current = true;
    setSaveState("saving");
    setSaveError(null);
    try {
      const res = await api.patch<StoryDto>(
        `/api/worlds/${worldId}/stories/${storyId}`,
        { ...updates, expectedVersion: lastSavedVersion.current ?? undefined },
      );
      // Clear only what we actually sent; edits made mid-flight stay pending.
      for (const key of Object.keys(updates) as Array<keyof StoryDto>) delete pendingUpdates.current[key];
      // Advance the optimistic-concurrency token with the server's updatedAt.
      // eslint-disable-next-line react-hooks/immutability
      lastSavedVersion.current = res.updatedAt;
      setLocalStory((prev) => (prev ? { ...prev, ...res } : prev));
      qc.setQueryData(queryKeys.story.detail(storyId), res);
      setSaveState("saved");
      qc.invalidateQueries({ queryKey: queryKeys.story.lyricsVersions(storyId) });
      qc.invalidateQueries({ queryKey: queryKeys.world.stories(worldId) });
    } catch (err) {
      // Restore the failed payload so Retry / Overwrite can re-flush it.
      pendingUpdates.current = { ...updates, ...pendingUpdates.current };
      const e = err as { message?: string; status?: number; details?: { current?: StoryDto } };
      const message = e?.message || "Could not save changes.";
      if (e?.status === 409) {
        setConflictServerVersion(e.details?.current?.updatedAt ?? null);
        setSaveState("conflict");
      } else {
        setSaveState("error");
      }
      setSaveError(message);
    } finally {
      saveInFlight.current = false;
      if (Object.keys(pendingUpdates.current).length > 0) {
        // New edits queued while this save was in flight — flush them next.
        saveTimer.current = window.setTimeout(() => {
          void flushSave();
        }, 300);
      }
    }
  }, [worldId, storyId, qc]);

  const scheduleSave = useCallback(
    (updates: Partial<StoryDto>) => {
      pendingUpdates.current = { ...pendingUpdates.current, ...updates };
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      setSaveState("saving");
      setSaveError(null);
      saveTimer.current = window.setTimeout(() => {
        void flushSave();
      }, 650);
    },
    [flushSave],
  );

  const retrySave = useCallback(() => {
    if (Object.keys(pendingUpdates.current).length === 0) {
      setSaveState("idle");
      return;
    }
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    setSaveState("saving");
    setSaveError(null);
    saveTimer.current = window.setTimeout(() => {
      void flushSave();
    }, 0);
  }, [flushSave]);

  /** Keep local edits but save on top of the server's current version. */
  const overwriteRemote = useCallback(() => {
    // Adopt the server's version so the next flush overwrites rather than
    // conflicts.
    // eslint-disable-next-line react-hooks/immutability
    if (conflictServerVersion) lastSavedVersion.current = conflictServerVersion;
    retrySave();
  }, [conflictServerVersion, retrySave]);

  /** Drop local pending edits and sync the workshop with the server state. */
  const reloadFromServer = useCallback(() => {
    pendingUpdates.current = {};
    setSaveError(null);
    setConflictServerVersion(null);
    setSaveState("idle");
    void qc
      .refetchQueries({ queryKey: queryKeys.story.detail(storyId) })
      .then(() => {
        const fresh = qc.getQueryData<StoryDto>(queryKeys.story.detail(storyId));
        if (fresh) {
          setLocalStory(fresh);
          lastSavedVersion.current = fresh.updatedAt;
        }
      });
  }, [qc, storyId]);

  function updateLocalStory(updates: Partial<StoryDto>) {
    setLocalStory((prev) => (prev ? { ...prev, ...updates } : prev));
    scheduleSave(updates);
  }

  // ── Delete ────────────────────────────────────────────────────────────────
  const del = useMutation({
    mutationFn: () => api.del<void>(`/api/worlds/${worldId}/stories/${storyId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.world.stories(worldId) });
      router.push(`/worlds/${worldId}`);
    },
  });

  // ── Send message ──────────────────────────────────────────────────────────
  const [sending, setSending] = useState(false);

  async function sendMessage(text: string) {
    if (!localStory) return;

    const userMsg: ConversationMessage = { id: nanoid(), role: "user", content: text };
    const loadingMsg: ConversationMessage = {
      id: nanoid(),
      role: "system",
      content: "",
      loading: true,
    };

    setOptimisticMessages((prev) => [...prev, userMsg, loadingMsg]);
    setSelectedChips(new Set());
    setSending(true);

    try {
      const body: DevelopRequest = { message: text };

      const res = await api.post<DevelopResponse>(
        `/api/worlds/${worldId}/stories/${storyId}/develop`,
        body,
      );

      // Invalidate to fetch fresh messages from the DB (which now include user, assistant, tools)
      await qc.invalidateQueries({ queryKey: queryKeys.story.messages(storyId) });
      if (res.toolsExecuted) {
        await qc.invalidateQueries({ queryKey: queryKeys.story.detail(storyId) });
        await qc.invalidateQueries({ queryKey: queryKeys.story.lyricsVersions(storyId) });
        await qc.invalidateQueries({ queryKey: queryKeys.world.stories(worldId) });
      }

      if (res.lyrics) {
        setLocalStory((prev) => (prev ? { ...prev, lyrics: res.lyrics as string } : prev));
      }
    } catch (err) {
      const errorMsg: ConversationMessage = {
        id: nanoid(),
        role: "system",
        content: `Something went wrong: ${(err as Error).message}`,
      };
      setOptimisticMessages((prev) => [...prev.slice(0, -1), errorMsg]);
    } finally {
      // Once messages are refreshed from query, clear our optimistics, except if we errored
      setOptimisticMessages([]);
      setSending(false);
    }
  }

  async function executeTool(toolCallId: string, approved: boolean) {
    if (!localStory) return;
    
    // Add optimistic loading indicator for tool execution
    const loadingMsg: ConversationMessage = {
      id: nanoid(),
      role: "system",
      content: "",
      loading: true,
    };
    setOptimisticMessages((prev) => [...prev, loadingMsg]);
    setSending(true);

    try {
      const body: ExecuteToolRequest = { toolCallId, approved };
      const res = await api.post<DevelopResponse>(
        `/api/worlds/${worldId}/stories/${storyId}/develop/execute`,
        body,
      );

      await qc.invalidateQueries({ queryKey: queryKeys.story.messages(storyId) });
      if (res.toolsExecuted) {
        await qc.invalidateQueries({ queryKey: queryKeys.story.detail(storyId) });
        await qc.invalidateQueries({ queryKey: queryKeys.story.lyricsVersions(storyId) });
        await qc.invalidateQueries({ queryKey: queryKeys.world.stories(worldId) });
      }

      if (res.lyrics) {
        setLocalStory((prev) => (prev ? { ...prev, lyrics: res.lyrics as string } : prev));
      }
    } catch (err) {
      const errorMsg: ConversationMessage = {
        id: nanoid(),
        role: "system",
        content: `Error executing tool: ${(err as Error).message}`,
      };
      setOptimisticMessages((prev) => [...prev.slice(0, -1), errorMsg]);
    } finally {
      setOptimisticMessages([]);
      setSending(false);
    }
  }

  // Chip click: single-select sends immediately; multi-select toggles selection
  function handleChipClick(chip: { id: string; label: string }, msg: ConversationMessage) {
    if (msg.multiSelect) {
      setSelectedChips((prev) => {
        const next = new Set(prev);
        if (next.has(chip.id)) next.delete(chip.id);
        else next.add(chip.id);
        return next;
      });
    } else {
      sendMessage(chip.label);
    }
  }

  // Send multi-selected chips as a combined message
  function sendSelectedChips() {
    if (selectedChips.size === 0) return;
    const chars = charsQ.data ?? [];
    const locs = locsQ.data ?? [];
    const allItems = [...chars.map((c) => ({ id: c.id, label: c.name })), ...locs.map((l) => ({ id: l.id, label: l.name }))];
    const labels = [...selectedChips]
      .map((id) => allItems.find((i) => i.id === id)?.label ?? id)
      .join(", ");

    // Patch character/location IDs directly if they look like UUIDs
    const uuidRe = /^[0-9a-f-]{36}$/i;
    const selectedCharIds = [...selectedChips].filter(
      (id) => uuidRe.test(id) && chars.some((c) => c.id === id),
    );
    const selectedLocIds = [...selectedChips].filter(
      (id) => uuidRe.test(id) && locs.some((l) => l.id === id),
    );
    if (selectedCharIds.length > 0 || selectedLocIds.length > 0) {
      updateLocalStory({
        characterIds: selectedCharIds,
        locationIds: selectedLocIds,
      });
    }

    sendMessage(labels);
  }

  // ── Loading / error states ────────────────────────────────────────────────
  // The page gates on the four queries that the whole workshop depends on.
  // On failure, surface a real error with a Retry affordance instead of
  // showing "Loading…" forever.
  const gateQueries = [
    { label: "story", q: storyQ },
    { label: "characters", q: charsQ },
    { label: "locations", q: locsQ },
    { label: "songs", q: songsQ },
  ];
  const gateError = gateQueries.find((g) => g.q.isError);

  const retryGate = useCallback(() => {
    if (storyQ.isError) void storyQ.refetch();
    if (charsQ.isError) void charsQ.refetch();
    if (locsQ.isError) void locsQ.refetch();
    if (songsQ.isError) void songsQ.refetch();
  }, [storyQ, charsQ, locsQ, songsQ]);

  if (gateError) {
    const err = gateError.q.error as Error | null;
    return (
      <div
        role="alert"
        className="p-4 rounded-[var(--radius-control)] border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 text-[var(--color-danger)] space-y-2"
      >
        <p className="font-mono text-[10px] uppercase tracking-widest font-semibold">
          Failed to load this story
        </p>
        <p className="text-[11px] leading-relaxed">
          Could not load {gateError.label}: {err?.message || "Unknown error"}
        </p>
        <Button size="sm" onClick={retryGate} className="cursor-pointer">
          Retry
        </Button>
      </div>
    );
  }

  if (!localStory || !charsQ.data || !locsQ.data || !songsQ.data) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 text-[var(--color-muted)]"
      >
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </div>
    );
  }

  const story = localStory;
  const characters = charsQ.data;
  const locations = locsQ.data;
  const songs = songsQ.data;

  // Featured song = the selected one, or the newest non-archived one (songs
  // are sorted newest-first by the API). Used for the header storyboard link.
  const nonArchivedSongs = songs.filter((s) => !s.archived);
  const featuredSong = story.selectedSongId
    ? nonArchivedSongs.find((s) => s.id === story.selectedSongId) || nonArchivedSongs[0]
    : nonArchivedSongs[0];

  const inputPlaceholder = "Chat with the assistant to build your story and generate a song...";

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <Link
          href={`/worlds/${worldId}`}
          className="inline-flex items-center gap-1 text-xs text-[var(--color-muted)] hover:text-[var(--color-fg)]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to world
        </Link>
        <div className="mt-2 flex items-center justify-between gap-3">
          <h1 className="font-mono text-2xl uppercase tracking-widest">{story.name}</h1>
          <div className="flex items-center gap-2">
            {featuredSong && (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/worlds/${worldId}/stories/${storyId}/songs/${featuredSong.id}/storyboard`}
                  className="font-mono text-[10px] uppercase tracking-wider"
                >
                  <Clapperboard className="h-3 w-3" /> Storyboard
                </Link>
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                if (confirm("Delete this story? This cannot be undone.")) del.mutate();
              }}
              disabled={del.isPending}
              size="sm"
              className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-danger)] font-mono uppercase tracking-wider cursor-pointer"
            >
              <Trash2 className="h-3 w-3 mr-1.5" /> Delete
            </Button>
          </div>
        </div>
      </div>

      {/* Autosave error / conflict banner */}
      {(saveState === "error" || saveState === "conflict") && saveError && (
        <div
          role="alert"
          className="p-3 rounded-[var(--radius-control)] border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 text-[var(--color-danger)]"
        >
          <p className="font-mono text-[10px] uppercase tracking-widest font-semibold">
            {saveState === "conflict" ? "Save conflict" : "Autosave failed"}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed">{saveError}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {saveState === "error" ? (
              <Button size="sm" onClick={retrySave} className="cursor-pointer">
                Retry
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={overwriteRemote} className="cursor-pointer">
                  Overwrite with my changes
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={reloadFromServer}
                  className="cursor-pointer"
                >
                  Discard my changes
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Split pane */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Left — Conversation */}
        <div className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-[var(--color-border)]/70 bg-[var(--color-surface)]/45 p-3 h-[calc(100vh-8rem)] min-h-[35rem]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--color-muted)]">
              Story Workshop
            </span>
          </div>

          {/* Thread — flex-1 with min-h-0 so it can shrink and scroll */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ConversationThread
              messages={allMessages}
              selectedChips={selectedChips}
              onChipClick={handleChipClick}
              onSendSelectedChips={sendSelectedChips}
              onExecuteTool={executeTool}
            />
          </div>

          {/* Multi-select confirm */}
          {selectedChips.size > 0 && (
            <Button
              type="button"
              size="sm"
              onClick={sendSelectedChips}
              className="w-full text-xs font-mono uppercase tracking-wider cursor-pointer"
            >
              Confirm selection ({selectedChips.size})
            </Button>
          )}

          <ChatInput
            onSend={sendMessage}
            disabled={sending}
            placeholder={inputPlaceholder}
          />
        </div>

        {/* Right — Artifact */}
        <ArtifactPanel
          worldId={worldId}
          storyId={storyId}
          story={{
            name: story.name,
            description: story.description,
            characterIds: story.characterIds ?? [],
            locationIds: story.locationIds ?? [],
            lengthSeconds: story.lengthSeconds,
            lyrics: story.lyrics ?? "",
            selectedSongId: story.selectedSongId,
          }}
          characters={characters}
          locations={locations}
          versions={versionsQ.data ?? []}
          moodImages={story.moodImages ?? []}
          songs={songs}
          onStoryUpdate={updateLocalStory}
          saveState={saveState}
        />
      </div>
    </div>
  );
}


