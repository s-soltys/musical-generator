import { db } from "@/db/client";
import { settings as settingsTable, type Settings } from "@/db/schema";
import { GenerationError } from "./errors";

export type { Settings };

/** Load the singleton settings row (or null when the table is empty). */
export async function getSettings(): Promise<Settings | null> {
  const [config] = await db.select().from(settingsTable).limit(1);
  return config ?? null;
}

/**
 * Return the configured OpenRouter API key or throw a 400 `GenerationError`.
 * Centralizes the settings-read + "key not configured" pattern that was
 * previously copy-pasted across AI modules and the develop routes.
 */
export function requireApiKey(
  config: Settings | null | undefined,
  message = "OpenRouter API key missing",
): string {
  const apiKey = config?.openrouterApiKey?.trim();
  if (!apiKey) throw new GenerationError(400, message);
  return apiKey;
}
