/**
 * Validation section schemas — examples and validators for each section
 * of the market validation report.
 *
 * Each section has:
 * - name: identifier
 * - keys: JSON keys this section produces
 * - example: concrete filled-out JSON (included in the prompt)
 * - validate(data, entryType?): programmatic validator returning { valid, errors }
 */

export const VALIDATION_SECTIONS = [
  {
    name: 'competitors_demand',
    keys: ['competitors', 'demand'],
    example: {
      competitors: {
        entries: [
          { name: 'Competitor A', url: 'https://example.com', pricing: '$9.99/mo', strengths: 'Good UI', weaknesses: 'No mobile app' },
        ],
        your_position: 'We offer X that they don\'t',
        gap_summary: 'No competitor does Y well',
      },
      demand: {
        signals: [
          { source: 'reddit', url: 'https://reddit.com/r/...', detail: 'User complaint about...', sentiment: 'negative' },
        ],
        signal_quality: 'Strong — multiple independent sources confirm demand',
        sustained_demand: true,
      },
    },
    validate(data) {
      const errors = []
      if (!data.competitors || typeof data.competitors !== 'object') {
        errors.push('Missing "competitors" object')
      } else {
        if (!Array.isArray(data.competitors.entries)) errors.push('competitors.entries must be an array')
        if (typeof data.competitors.gap_summary !== 'string') errors.push('competitors.gap_summary must be a string')
      }
      if (!data.demand || typeof data.demand !== 'object') {
        errors.push('Missing "demand" object')
      } else {
        if (!Array.isArray(data.demand.signals)) errors.push('demand.signals must be an array')
      }
      return { valid: errors.length === 0, errors }
    },
  },
  {
    name: 'users_monetisation',
    keys: ['target_users', 'monetisation'],
    example: {
      target_users: {
        primary: 'Developers building hardware projects',
        secondary: 'Hobbyist makers',
        current_solution: 'Using PuTTY or CoolTerm',
        willingness_to_pay: 'Low — used to free tools, but would pay for time-saving features',
        gap_for_projects: 'Current features cover basic needs but lack protocol analysis',
      },
      monetisation: {
        models: ['freemium', 'one-time purchase'],
        pricing_benchmarks: 'Competitors charge $0-29 one-time',
        recommended_strategy: 'Freemium with $29 pro tier',
        pricing_rationale: 'Maker audience dislikes subscriptions',
        free_vs_paid_split: 'Free: basic serial. Paid: protocol analysis, logging, macros',
        revenue_estimate: '~$2-5k/month at 200 paying users',
      },
    },
    validate(data) {
      const errors = []
      if (!data.target_users || typeof data.target_users !== 'object') {
        errors.push('Missing "target_users" object')
      } else {
        if (typeof data.target_users.primary !== 'string') errors.push('target_users.primary must be a string')
      }
      if (!data.monetisation || typeof data.monetisation !== 'object') {
        errors.push('Missing "monetisation" object')
      } else {
        if (!Array.isArray(data.monetisation.models)) errors.push('monetisation.models must be an array')
        if (typeof data.monetisation.recommended_strategy !== 'string') errors.push('monetisation.recommended_strategy must be a string')
      }
      return { valid: errors.length === 0, errors }
    },
  },
  {
    name: 'gtm_effort',
    keys: ['go_to_market', 'effort_vs_opportunity'],
    example: {
      go_to_market: {
        channels: ['Product Hunt', 'Reddit communities', 'SEO'],
        communities: ['r/arduino', 'r/esp32', 'Hackaday'],
        launch_sequence: 'Soft launch on forums -> Product Hunt -> public release',
        minimum_viable_launch: 'Landing page + direct download + forum posts',
        pre_launch_requirements: 'Add premium features, create landing page',
      },
      effort_vs_opportunity: {
        build_effort: 'medium',
        key_challenges: ['CDR accreditation', 'bank API integration'],
        maintenance_burden: 'Medium — bank APIs change frequently',
        market_size_proxy: '~50k potential users in AU market',
        roi_estimate: 'Break-even at 500 subscribers, achievable in 6 months',
      },
    },
    validate(data) {
      const errors = []
      if (!data.go_to_market || typeof data.go_to_market !== 'object') {
        errors.push('Missing "go_to_market" object')
      } else {
        if (!Array.isArray(data.go_to_market.channels)) errors.push('go_to_market.channels must be an array')
      }
      if (!data.effort_vs_opportunity || typeof data.effort_vs_opportunity !== 'object') {
        errors.push('Missing "effort_vs_opportunity" object')
      } else {
        if (typeof data.effort_vs_opportunity.build_effort !== 'string') errors.push('effort_vs_opportunity.build_effort must be a string')
      }
      return { valid: errors.length === 0, errors }
    },
  },
  {
    name: 'risks_recommendation',
    keys: ['risks', 'recommendation', 'confidence', 'rationale', 'next_steps'],
    example: {
      risks: {
        technical: ['API dependency on bank providers'],
        market: ['Dominant incumbent could add this feature'],
        execution: ['Need CDR accreditation — 6-12 month process'],
        regulatory: ['Financial data privacy regulations'],
      },
      recommendation: 'pursue',
      confidence: 'medium',
      rationale: 'Strong demand signal with a clear gap. Main risk is regulatory overhead but intermediary services exist.',
      next_steps: ['Research CDR intermediaries', 'Build MVP with mock data', 'Validate pricing with surveys'],
    },
    validate(data, entryType) {
      const errors = []
      if (!data.risks || typeof data.risks !== 'object') errors.push('Missing "risks" object')
      if (typeof data.recommendation !== 'string') {
        errors.push('Missing "recommendation" string')
      } else {
        const projectRecs = ['monetise_now', 'monetise_after', 'pivot', 'open_source', 'shelve']
        const proposalRecs = ['pursue', 'park', 'kill']
        const valid = entryType === 'project' ? projectRecs : proposalRecs
        if (!valid.includes(data.recommendation)) {
          errors.push(`recommendation must be one of: ${valid.join(', ')}`)
        }
      }
      if (!['high', 'medium', 'low'].includes(data.confidence)) errors.push('confidence must be high, medium, or low')
      if (typeof data.rationale !== 'string' || data.rationale.length < 20) errors.push('rationale must be a string of at least 20 characters')
      if (!Array.isArray(data.next_steps) || data.next_steps.length === 0) errors.push('next_steps must be a non-empty array')
      return { valid: errors.length === 0, errors }
    },
  },
]

export const CHALLENGE_SCHEMA = {
  example: {
    competitor_challenges: 'The analysis overestimates the CDR moat because...',
    demand_challenges: 'The Reddit signals might represent a vocal minority...',
    monetisation_challenges: 'The freemium model assumes...',
    go_to_market_challenges: 'Product Hunt success rate for finance tools is low...',
    overlooked_risks: ['Data breach liability', 'Support burden for bank integrations'],
    confidence_adjustment: 'lower',
    adjusted_recommendation: 'park — wait for CDR intermediary costs to decrease',
  },
  validate(data) {
    const errors = []
    if (typeof data.competitor_challenges !== 'string') errors.push('Missing competitor_challenges string')
    if (typeof data.demand_challenges !== 'string') errors.push('Missing demand_challenges string')
    if (typeof data.confidence_adjustment !== 'string') errors.push('Missing confidence_adjustment')
    return { valid: errors.length === 0, errors }
  },
}
