/**
 * @module engineInterface
 * Documentation/contract for CLI engine implementations.
 *
 * Each engine (Claude Code, Cursor) implements these methods:
 *
 * getCommand() → string
 *   Returns the CLI command name (e.g., 'claude', 'agent').
 *
 * buildTaskArgs(options) → string[]
 *   Returns CLI argument array for task execution.
 *   options: { prompt, systemPromptFile, model, resumeSessionId, mode, allowedTools }
 *
 * buildChatArgs(options) → string[]
 *   Returns CLI argument array for chat streaming. (Optional — not all engines support chat.)
 *   options: { prompt, systemPromptFile, systemPrompt, model, resumeSessionId, allowedTools,
 *              disallowedTools, jsonSchema, responseMode }
 *
 * parseResult(stdout, lastAssistantText) → { result, usage, cost, sessionId, error, durationMs }
 *   Parses CLI output into a normalized result object.
 *
 * parseChatResult(stdout, lastAssistantText, responseMode) → { result, structuredOutput, usage, cost, sessionId, error }
 *   Parses chat CLI output into a normalized result object.
 *
 * cleanup(taskId, projectPath)
 *   Post-task cleanup (temp files, cursor .mdc, etc.).
 */
