import { z } from "zod";

export const STORY_LENGTHS = Array.from(
  { length: (180 - 30) / 15 + 1 },
  (_, i) => 30 + i * 15,
);

export const worldCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  artStyle: z.string().trim().min(1, "Art style is required"),
  description: z.string().trim().min(1, "Description is required"),
});

export const worldUpdateSchema = worldCreateSchema.partial();

export const characterCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().min(1, "Description is required"),
});

export const characterUpdateSchema = z.object({
  description: z.string().trim().min(1, "Description is required"),
});

export const locationCreateSchema = characterCreateSchema;
export const locationUpdateSchema = characterUpdateSchema;

export const storyCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().min(1, "Description is required"),
  characterIds: z.array(z.string().uuid()).min(1, "Pick at least one character"),
  locationIds: z.array(z.string().uuid()).default([]),
  lengthSeconds: z
    .number()
    .int()
    .refine((v) => STORY_LENGTHS.includes(v), {
      message: "Length must be a multiple of 15 between 30 and 180",
    })
    .default(60),
  lyrics: z.string().trim().default(""),
  selectedSongId: z.union([z.string().uuid(), z.null()]).optional(),
});

/**
 * Optimistic-concurrency token for story autosave. The client echoes the story's
 * `updatedAt` at the time of editing; the server rejects the PATCH with 409 when
 * the row was modified since (see updateStory in lib/services/stories.ts).
 * This field is consumed by the route and never written to the DB.
 */
export const storyUpdateSchema = storyCreateSchema.partial().extend({
  expectedVersion: z.string().max(64).optional(),
});

/** A single storyboard section as saved on a song. */
export const songSectionSchema = z.object({
  startSeconds: z.number().nonnegative(),
  endSeconds: z.number().nonnegative(),
  description: z.string(),
  mood: z.string(),
  characters: z.string(),
  scenes: z.string(),
});

export const clipTransitionSchema = z.enum(["cut", "fade", "dissolve"]);

/** Absolute sanity cap for timeline fields (song-level bounds are applied at export). */
const TIMELINE_MAX_SECONDS = 86400;

/**
 * Fields editable on an existing storyboard clip. All optional; explicit
 * `null` clears an optional value (timing, transition, asset selection).
 */
export const clipUpdateSchema = z
  .object({
    description: z.string().trim().min(1).max(2000).optional(),
    startSeconds: z.number().int().min(0).max(TIMELINE_MAX_SECONDS).nullable().optional(),
    durationSeconds: z.number().int().min(1).max(TIMELINE_MAX_SECONDS).nullable().optional(),
    transition: clipTransitionSchema.nullable().optional(),
    selectedVideoId: z.string().uuid().nullable().optional(),
    selectedImageId: z.string().uuid().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

/** Reorder request: a permutation of one section's clip ids. */
export const clipReorderSchema = z.object({
  sectionIndex: z.number().int().nonnegative(),
  orderedClipIds: z.array(z.string().uuid()).min(1),
});

/**
 * Fields editable on an existing song. Includes `subtitles` (SRT) and `sections`
 * so the storyboard editor's debounced autosave can persist them.
 */
export const songUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  archived: z.boolean().optional(),
  subtitles: z.string().optional(),
  sections: z.array(songSectionSchema).optional(),
});

export const songGenerateSchema = z.object({
  lengthSeconds: z
    .number()
    .int()
    .refine((v) => STORY_LENGTHS.includes(v), {
      message: "Length must be a multiple of 15 between 30 and 180",
    })
    .optional(),
  lyrics: z.string().trim().optional(),
});

export const imageOwnerKindSchema = z.enum([
  "world_mood",
  "character",
  "location",
  "story_mood",
  "song_clip",
]);

export const settingsUpdateSchema = z.object({
  // null = clear; undefined = leave alone; string = set new value.
  openrouterApiKey: z
    .union([z.string().trim().min(1).max(400), z.null()])
    .optional(),
  taskModels: z.record(z.string().trim().min(1), z.string().trim().min(1)).optional(),
});

export type WorldCreate = z.infer<typeof worldCreateSchema>;
export type CharacterCreate = z.infer<typeof characterCreateSchema>;
export type LocationCreate = z.infer<typeof locationCreateSchema>;
export type StoryCreate = z.infer<typeof storyCreateSchema>;
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;
