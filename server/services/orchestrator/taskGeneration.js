/**
 * Task-generation prompt — builds the prompt Dex uses to break an approved
 * brief into concrete per-department tasks. Invoked when the CEO hits
 * "Generate Tasks" on a project.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/taskGeneration
 */
import { getDb } from '../../db/sqlite.js'
import { NotFoundError } from '../../utils/errors.js'
import { getPlaybook } from './playbook.js'

/**
 * Build prompt for generating tasks from a brief.
 * Used when CEO hits "Generate Tasks" on a project.
 */
export function buildTaskGenerationPrompt(projectId) {
  const db = getDb()

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const brief = db.prepare(`
    SELECT content_json FROM briefs
    WHERE project_id = ? AND status = 'approved'
    ORDER BY version DESC LIMIT 1
  `).get(projectId)
  if (!brief) throw new NotFoundError('Brief', projectId)

  const briefContent = JSON.parse(brief.content_json)

  // Read all playbooks to understand what each department does
  const deptSummaries = []
  for (const deptId of ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']) {
    const pb = getPlaybook(deptId)
    if (pb) {
      const roleMatch = pb.match(/## Role\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
      const outputsMatch = pb.match(/## Outputs?\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
      deptSummaries.push(`### ${deptId}\nRole: ${roleMatch}\nOutputs: ${outputsMatch}\n`)
    }
  }

  const sessionKey = `agent:main:orchestrator:proj-${projectId}:task-gen`

  const prompt = `## Task Generation for Project: ${project.name}

You are Dex, the Chief of Staff. Your job is to break this project brief into concrete, actionable tasks assigned to the right departments.

## Project Brief

**Name:** ${briefContent.name}
**Description:** ${briefContent.description || 'N/A'}
**Problem:** ${briefContent.problem || 'N/A'}
**Target Users:** ${briefContent.targetUsers || 'N/A'}

**Must-Have Features:**
${(briefContent.features?.must || []).map(f => `- ${f}`).join('\n') || '- None specified'}

**Should-Have Features:**
${(briefContent.features?.should || []).map(f => `- ${f}`).join('\n') || '- None'}

**Could-Have Features:**
${(briefContent.features?.could || []).map(f => `- ${f}`).join('\n') || '- None'}

**Tech Stack:** ${briefContent.techStack || 'N/A'}
**Constraints:** ${briefContent.constraints || 'N/A'}
**Success Metrics:** ${briefContent.successMetrics || 'N/A'}

## Available Departments
${deptSummaries.join('\n')}

## Instructions

Generate tasks for this project. Consider:
1. What does each stage need? (spec, design, build, test, launch)
2. Which department handles each task?
3. What's the priority? (critical, high, medium, low)
4. Keep tasks focused — one clear deliverable per task
5. **Engineering build tasks must be vertical slices** — each task produces end-to-end functionality
6. **First engineering task must be "scaffolding"** — project setup, structure, tooling, architecture doc
7. **Last engineering task should be "integration"** — verify everything works together
8. For engineering tasks, use this structured description format:
   **What to build:** / **Acceptance criteria:** (bullet, testable) / **Primary files:** / **Out of scope:** / **Dependencies:**
9. Not every department needs tasks — skip departments that aren't relevant to this project
10. Be practical — this is a ${briefContent.description?.length > 100 ? 'complex' : 'simple'} project

Respond with ONLY a JSON array. No markdown, no explanation. Each task:
\`\`\`json
[
  {
    "title": "Task title",
    "description": "**What to build:**\nDetail.\n\n**Acceptance criteria:**\n- Criterion\n\n**Primary files:**\n- path/file.js\n\n**Out of scope:**\n- Not this feature\n\n**Dependencies:**\n- Requires: prior task",
    "department_id": "product|design|engineering|qa|ops|marketing",
    "stage": "spec|design|build|test|launch",
    "priority": "critical|high|medium|low",
    "task_type": "scaffolding|feature|integration"
  }
]
\`\`\`

task_type is required for engineering build tasks. Use "scaffolding" for the first, "integration" for the last, "feature" for all others. Non-engineering tasks can omit task_type.

After the JSON array, end your response with the completion marker (TASK_COMPLETE wrapped in HTML comment tags) on its own line.
`

  return { prompt, sessionKey, project, briefContent }
}
