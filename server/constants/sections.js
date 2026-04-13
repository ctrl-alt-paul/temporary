// Valid section constants for canvas and project-chat extractors.

/**
 * Valid canvas sections for Ideas Lab.
 * Used by canvasExtractor and ideasService.
 */
export const VALID_CANVAS_SECTIONS = [
  'name', 'description', 'problem', 'users', 'features', 'design',
  'tech', 'scale', 'monetisation', 'competitive', 'constraints',
  'risks', 'metrics', 'decisions', 'questions'
];

/**
 * Valid extraction sections for Project Chat.
 * Used by projectChatExtractor.
 */
export const VALID_PROJECT_CHAT_SECTIONS = [
  'proposed_tasks', 'task_changes', 'removals',
  'brief_changes', 'decisions', 'questions'
];
