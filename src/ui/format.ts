// Shared UI formatting helpers adapted from OpenClaw's Control UI.

import { formatDurationHuman } from "@/infra/format-time/format-duration";
import { formatRelativeTimestamp } from "@/infra/format-time/format-relative";
import { stripAssistantInternalScaffolding } from "@/shared/text/assistant-visible-text";

export { formatRelativeTimestamp, formatDurationHuman };

// Format a millisecond timestamp into a readable local string.
export function formatMs(ms?: number | null): string {
  if (!ms && ms !== 0) {
    return "n/a";
  }
  return new Date(ms).toLocaleString();
}

// Join a list of values into a human-friendly comma-separated string.
export function formatList(values?: Array<string | null | undefined>): string {
  if (!values || values.length === 0) {
    return "none";
  }
  return values.filter((v): v is string => Boolean(v && v.trim())).join(", ");
}

// Clamp text to a maximum length, adding an ellipsis when truncated.
export function clampText(value: string, max = 120): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}

// Truncate text with metadata about truncation and original length.
export function truncateText(
  value: string,
  max: number,
): {
  text: string;
  truncated: boolean;
  total: number;
} {
  if (value.length <= max) {
    return { text: value, truncated: false, total: value.length };
  }
  return {
    text: value.slice(0, Math.max(0, max)),
    truncated: true,
    total: value.length,
  };
}

// Parse a string into a number with a safe fallback.
export function toNumber(value: string, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Split a comma / newline separated list into trimmed non-empty entries.
export function parseList(input: string): string[] {
  return input
    .split(/[,\\n]/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

// Strip internal assistant thinking / reasoning tags for user-visible text.
export function stripThinkingTags(value: string): string {
  return stripAssistantInternalScaffolding(value);
}

// Format monetary cost with sensible precision and fallbacks.
export function formatCost(cost: number | null | undefined, fallback = "$0.00"): string {
  if (cost == null || !Number.isFinite(cost)) {
    return fallback;
  }
  if (cost === 0) {
    return "$0.00";
  }
  if (cost < 0.01) {
    return `$${cost.toFixed(4)}`;
  }
  if (cost < 1) {
    return `$${cost.toFixed(3)}`;
  }
  return `$${cost.toFixed(2)}`;
}

// Format token counts into compact units: 123, 1.2k, 3M, etc.
export function formatTokens(tokens: number | null | undefined, fallback = "0"): string {
  if (tokens == null || !Number.isFinite(tokens)) {
    return fallback;
  }
  if (tokens < 1000) {
    return String(Math.round(tokens));
  }
  if (tokens < 1_000_000) {
    const k = tokens / 1000;
    return k < 10 ? `${k.toFixed(1)}k` : `${Math.round(k)}k`;
  }
  const m = tokens / 1_000_000;
  return m < 10 ? `${m.toFixed(1)}M` : `${Math.round(m)}M`;
}

// Format a fractional value as a percentage with one decimal place.
export function formatPercent(value: number | null | undefined, fallback = "—"): string {
  if (value == null || !Number.isFinite(value)) {
    return fallback;
  }
  return `${(value * 100).toFixed(1)}%`;
}

