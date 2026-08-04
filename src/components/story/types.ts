// Shared types for the conversational story workshop.
// API contract types (DevelopRequest/DevelopResponse/ExecuteToolRequest) live
// in lib/api so the lib layer never depends on the UI layer.

export type MessageRole = "system" | "user" | "assistant" | "tool";

import type { ToolCall } from "@/db/schema";

export type { DevelopRequest, DevelopResponse, ExecuteToolRequest } from "@/lib/api";

export type ConversationMessage = {
  id: string;
  role: MessageRole;
  content: string | null;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  /** Suggestion chips rendered below a system question */
  chips?: { id: string; label: string }[];
  /** Whether the chips are multi-selectable */
  multiSelect?: boolean;
  /** Whether this message is a loading/thinking placeholder */
  loading?: boolean;
};
