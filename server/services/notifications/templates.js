/**
 * @module notifications/templates
 * Phase E §05 §3 — body_template functions. Each internal notification key
 * maps to a {title, body} pair composed from audit event metadata.
 *
 * Keys match the map in notificationDispatcher.js NOTIFICATION_RULES and the
 * synthetic keys produced by the TASK_STATUS_CHANGED splitter (§05 §2).
 *
 * Templates are forgiving: missing fields render as '—' rather than throwing.
 * Callers that don't want a body should omit the entry from this map.
 */

/** @typedef {{title?:string, body?:string}} TemplateOutput */

const fallback = (s) => (s == null || s === '' ? '—' : String(s))

/**
 * @type {Record<string, (evt: {project_id?:string, entity_id?:string, message?:string, metadata?:Object}) => TemplateOutput>}
 */
export const TEMPLATES = {
  // Task lifecycle (split from TASK_STATUS_CHANGED)
  'task.started': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — started`,
      body: m.specialist || m.engine
        ? `Agent ${fallback(m.specialist)} on ${fallback(m.engine)}${m.model ? `/${m.model}` : ''}.`
        : evt.message || 'Task moved to in_progress.',
    }
  },
  'task.review_pending': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — awaiting review`,
      body: 'Task finished; deliverable is ready for your approval.',
    }
  },
  'task.reset': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — reset to queued`,
      body: evt.message || 'Task was moved back to queued.',
    }
  },
  'task.blocked': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — blocked`,
      body: fallback(m.reason || evt.message),
    }
  },
  'task.completed': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — complete`,
      body: m.cost_usd != null ? `Cost: $${Number(m.cost_usd).toFixed(3)}.` : (evt.message || undefined),
    }
  },
  'task.quality_floor_pause': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — paused (quality floor)`,
      body: `${fallback(m.triggered_signal || 'Specialist vetoed the proposed tier')}. Three options: approve higher tier / wait / force-run.`,
    }
  },
  'task.credits_pause': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.task_title || m.title)} — paused (credits)`,
      body: `${fallback(m.provider || 'Provider')} out of credits${m.eta ? `. Reset ${m.eta}` : ''}.`,
    }
  },

  // Plan lifecycle (§04)
  'plan.proposed': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `Plan ready for review${m.project_name ? ` — ${m.project_name}` : ''}`,
      body: `${fallback(m.task_count)} tasks, est $${fallback(m.total_cost_usd)}, ${fallback(m.total_duration_min)} min. Review in chat.`,
    }
  },
  'plan.approved': (evt) => {
    const m = evt.metadata || {}
    return { title: 'Plan approved', body: `First task starting ${fallback(m.first_start)}.` }
  },
  'plan.rejected': () => ({ title: 'Plan rejected', body: 'No work queued.' }),
  'plan.materialised': (evt) => {
    const m = evt.metadata || {}
    return { title: 'Plan materialised', body: `${fallback(m.job_count)} jobs queued from ${fallback(m.start_at)}.` }
  },
  'plan.drift': (evt) => {
    const m = evt.metadata || {}
    return {
      title: 'Plan drift',
      body: `Tier for ${fallback(m.task_title)} changed at dispatch (${fallback(m.from_tier)} → ${fallback(m.to_tier)}). Est delta +$${fallback(m.cost_delta_usd)}.`,
    }
  },
  'plan.delayed': (evt) => {
    const m = evt.metadata || {}
    return { title: 'Plan delayed', body: `${fallback(m.task_title)} overran by ${fallback(m.delta_min)}m; remaining tasks pushed.` }
  },

  // Stage + project
  'stage.standup': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `Stage standup — ${fallback(m.from_stage)} → ${fallback(m.to_stage)}`,
      body: evt.message || '',
    }
  },
  'project.completed': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `${fallback(m.project_name)} — complete`,
      body: `$${fallback(m.total_cost_usd)} over ${fallback(m.days)}d. Report: ${fallback(m.report_url)}.`,
    }
  },

  // Proposals + authority
  'proposal.created_by_dex': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `Dex filed proposal: ${fallback(m.title)}`,
      body: `Source: ${fallback(m.source)}, type: ${fallback(m.type)}. Review in Proposals.`,
    }
  },
  'proposal.validation_started': (evt) => {
    const m = evt.metadata || {}
    return { title: `Validation started`, body: `${fallback(m.proposal_title)} on ${fallback(m.provider)}/${fallback(m.model)}.` }
  },
  'proposal.validation_completed': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `Validation complete: ${fallback(m.proposal_title)}`,
      body: `Recommendation: ${fallback(m.recommendation)}, confidence ${fallback(m.confidence)}.`,
    }
  },
  'authority.escalation_queued': (evt) => {
    const m = evt.metadata || {}
    return {
      title: `Approval needed: ${fallback(m.tool)}`,
      body: `Scope: ${fallback(m.scope)}. Reason: ${fallback(m.rationale)}.`,
    }
  },
}

/**
 * Apply a template for an event_type, returning {title, body} or null when
 * no template is registered. Title is preferred from the template; falls
 * back to the raw message passed in when template omits it.
 */
export function applyTemplate(eventType, evt) {
  const fn = TEMPLATES[eventType]
  if (!fn) return null
  try {
    const out = fn(evt) || {}
    return {
      title: out.title || evt.title || evt.message || eventType,
      body: out.body || evt.body || null,
    }
  } catch {
    return null
  }
}
