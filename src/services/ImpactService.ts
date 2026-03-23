/**
 * Impact assessment frontend service.
 */

const API_BASE = '/api'

async function fetchJson(path: string, opts?: RequestInit) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }))
    throw new Error(err.error || `HTTP ${res.status}`)
  }
  return res.json()
}

// ─── Types ──────────────────────────────────────────────────────────────

export interface BriefStaleness {
  stale: boolean
  briefId?: string
  ideaId?: string
  newerItemsCount?: number
  briefCreatedAt?: string
  reason?: string
}

export interface ImpactAssessmentItem {
  id: string
  assessment_id: string
  task_id: string
  impact_level: 'none' | 'minor' | 'major' | 'invalidated'
  reasoning: string | null
  recommendation: 'keep' | 'update' | 'remove' | 'review'
  ceo_decision: 'approved' | 'dismissed' | 'modified' | null
  ceo_notes: string | null
  decided_at: string | null
  task_title: string
  task_status: string
  task_stage: string
  department_name: string | null
}

export interface ImpactQuestion {
  id: string
  assessment_id: string
  question: string
  answer: string | null
  status: 'pending' | 'answered'
  created_at: string
  answered_at: string | null
}

export interface ImpactAssessment {
  id: string
  project_id: string
  from_brief_id: string
  to_brief_id: string
  status: 'pending' | 'analysing' | 'ready' | 'reviewed' | 'dismissed'
  diff: {
    changes: Array<{
      field: string
      type: 'added' | 'removed' | 'modified'
      from?: unknown
      to?: unknown
      details?: unknown
    }>
    addedFields: string[]
    removedFields: string[]
    modifiedFields: string[]
    hasChanges: boolean
  } | null
  summary: string | null
  items: ImpactAssessmentItem[]
  questions: ImpactQuestion[]
  pendingQuestions: number
  created_at: string
  reviewed_at: string | null
}

// ─── API Calls ──────────────────────────────────────────────────────────

export async function checkBriefStaleness(projectId: string): Promise<BriefStaleness> {
  return fetchJson(`/impact/staleness/${projectId}`)
}

export async function createAssessment(projectId: string, fromBriefId: string, toBriefId: string): Promise<ImpactAssessment | { noChanges: true }> {
  return fetchJson('/impact/assessments', {
    method: 'POST',
    body: JSON.stringify({ projectId, fromBriefId, toBriefId }),
  })
}

export async function getAssessment(id: string): Promise<ImpactAssessment> {
  const data = await fetchJson(`/impact/assessments/${id}`)
  return data.assessment
}

export async function getActiveAssessment(projectId: string): Promise<ImpactAssessment | null> {
  const data = await fetchJson(`/impact/active/${projectId}`)
  return data.assessment
}

export async function updateAssessmentStatus(id: string, status: string): Promise<void> {
  await fetchJson(`/impact/assessments/status/${id}`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  })
}

export async function updateAssessmentItem(itemId: string, updates: {
  impact_level?: string; reasoning?: string; recommendation?: string;
}): Promise<void> {
  await fetchJson(`/impact/items/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
}

export async function decideOnItem(itemId: string, decision: string, notes?: string): Promise<void> {
  await fetchJson(`/impact/items/decide/${itemId}`, {
    method: 'POST',
    body: JSON.stringify({ decision, notes }),
  })
}

export async function addQuestion(assessmentId: string, question: string): Promise<ImpactQuestion> {
  return fetchJson(`/impact/questions/${assessmentId}`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  })
}

export async function answerQuestion(questionId: string, answer: string): Promise<{ allAnswered: boolean }> {
  return fetchJson(`/impact/questions/answer/${questionId}`, {
    method: 'POST',
    body: JSON.stringify({ answer }),
  })
}
