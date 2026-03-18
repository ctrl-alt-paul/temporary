// Markdown rendering pipeline for assistant messages, mirroring OpenClaw Control UI.

import { marked } from "marked";
import { stripThinkingTags } from "./format";

// Configure marked once for GitHub-flavoured markdown with tables enabled.
marked.setOptions({
  gfm: true,
  breaks: true,
  tables: true,
});

// Render assistant-visible markdown to HTML, after stripping internal tags.
export function renderAssistantMarkdown(raw: string): string {
  const visible = stripThinkingTags(raw ?? "");
  return marked.parse(visible) as string;
}

