/**
 * Parse Ollama model tags into human-readable descriptors.
 * Examples:
 *   "27b"              -> "27B params"
 *   "27b-cloud"        -> "27B params · Cloud-hosted"
 *   "e4b-it-q4_K_M"    -> "4B efficient · Instruction-tuned · 4-bit K-quant Medium"
 *   "27b-it-qat"       -> "27B params · Instruction-tuned · Quantization-aware trained"
 */

type TagFacts = {
  paramSize: string | null
  efficient: boolean
  instructionTuned: boolean
  cloud: boolean
  qat: boolean
  quantization: string | null
  precision: string | null
  embedding: boolean
}

/** A visual chip describing one aspect of a model tag. */
export type TagChip = {
  label: string
  tooltip: string
  /** Colour tier: tokens picked from design system accent palette */
  tone: 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'cyan' | 'gray'
  /** True when this chip marks a widely-recommended choice */
  recommended?: boolean
}

/** Parse a tag string (the part after the `:`) into structured facts. */
export function parseTag(tag: string): TagFacts {
  const facts: TagFacts = {
    paramSize: null,
    efficient: false,
    instructionTuned: false,
    cloud: false,
    qat: false,
    quantization: null,
    precision: null,
    embedding: false,
  }

  if (!tag) return facts

  const segments = tag.toLowerCase().split('-')
  for (const seg of segments) {
    // Parameter size: "4b", "27b", "270m", "e4b"
    const efficientMatch = seg.match(/^e(\d+(?:\.\d+)?)b$/)
    if (efficientMatch) {
      facts.paramSize = `${efficientMatch[1]}B`
      facts.efficient = true
      continue
    }
    const sizeMatch = seg.match(/^(\d+(?:\.\d+)?)(b|m)$/)
    if (sizeMatch) {
      facts.paramSize = `${sizeMatch[1]}${sizeMatch[2].toUpperCase()}`
      continue
    }

    if (seg === 'it') { facts.instructionTuned = true; continue }
    if (seg === 'cloud') { facts.cloud = true; continue }
    if (seg === 'qat') { facts.qat = true; continue }
    if (seg === 'embed' || seg === 'embedding') { facts.embedding = true; continue }

    // Quantization: "q4_k_m", "q8_0", "q5_k_s"
    const quantMatch = seg.match(/^q(\d+)(?:_([klm0-9])(?:_([sml]))?)?$/i)
    if (quantMatch) {
      const bits = quantMatch[1]
      const scheme = quantMatch[2]
      const tier = quantMatch[3]
      let label = `${bits}-bit`
      if (scheme && scheme.toLowerCase() === 'k') {
        label += ' K-quant'
        if (tier) label += ` ${tier.toUpperCase() === 'S' ? 'Small' : tier.toUpperCase() === 'M' ? 'Medium' : 'Large'}`
      } else if (scheme && scheme === '0') {
        label += ' (legacy)'
      }
      facts.quantization = label
      continue
    }

    // Precision: fp16, f16, bf16, f32
    if (/^(fp16|f16|bf16|fp32|f32)$/.test(seg)) {
      facts.precision = seg.toUpperCase().replace('FP', 'FP')
      continue
    }
  }

  return facts
}

/**
 * Build a compact human-readable description from a tag.
 * Returns null if the tag has no meaningful segments (e.g. "latest").
 */
export function describeTag(tag: string): string | null {
  const f = parseTag(tag)
  const parts: string[] = []

  if (f.paramSize) {
    parts.push(f.efficient ? `${f.paramSize} efficient` : `${f.paramSize} params`)
  }
  if (f.instructionTuned) parts.push('Instruction-tuned')
  if (f.cloud) parts.push('Cloud-hosted')
  if (f.qat) parts.push('Quantization-aware trained')
  if (f.quantization) parts.push(f.quantization)
  if (f.precision) parts.push(f.precision)
  if (f.embedding) parts.push('Embedding model')

  return parts.length > 0 ? parts.join(' · ') : null
}

/**
 * Classify a quantization string into a human label + colour tone + recommendation.
 * Used internally by `tagToChips`.
 */
function quantChip(bits: number, scheme: string | null, tier: string | null): TagChip {
  // Recommended sweet spots for local inference:
  // - 4-bit K-quant Medium (best balance of size/quality)
  // - 5-bit K-quant Medium (slightly better quality, still small)
  // - 6-bit K (near-lossless, moderate size)
  // - 8-bit (near-original, larger)
  // QAT models retain quality even at lower bits.
  const t = tier?.toLowerCase()
  const isK = scheme?.toLowerCase() === 'k'

  if (bits === 4 && isK && t === 'm') {
    return { label: '4-bit (balanced)', tooltip: '4-bit K-quant Medium — the sweet spot for local models: good quality, ~¼ the size of full precision', tone: 'green', recommended: true }
  }
  if (bits === 5 && isK && t === 'm') {
    return { label: '5-bit (high quality)', tooltip: '5-bit K-quant Medium — better quality than 4-bit, slightly larger', tone: 'green', recommended: true }
  }
  if (bits === 6 && isK) {
    return { label: '6-bit (near-lossless)', tooltip: '6-bit K-quant — near-lossless quality, ~40% of full precision size', tone: 'green', recommended: true }
  }
  if (bits === 8) {
    return { label: '8-bit (near-original)', tooltip: '8-bit quantization — nearly identical to full precision, about half the size', tone: 'blue' }
  }
  if (bits === 3 && isK) {
    return { label: '3-bit (small)', tooltip: '3-bit K-quant — smaller but quality starts to drop', tone: 'amber' }
  }
  if (bits === 2) {
    return { label: '2-bit (tiny)', tooltip: '2-bit — very small, noticeable quality loss', tone: 'red' }
  }
  // Fallback
  const size = tier ? ` (${tier.toUpperCase() === 'S' ? 'small' : tier.toUpperCase() === 'M' ? 'medium' : 'large'})` : ''
  return { label: `${bits}-bit${size}`, tooltip: `${bits}-bit quantization`, tone: 'gray' }
}

/**
 * Convert a tag into an array of visual chips for rendering.
 * Each chip has a short label, a verbose tooltip, a colour tone, and an
 * optional `recommended` flag.
 */
export function tagToChips(tag: string): TagChip[] {
  const f = parseTag(tag)
  const chips: TagChip[] = []

  if (f.paramSize) {
    chips.push(f.efficient
      ? {
          label: `${f.paramSize} efficient`,
          tooltip: `${f.paramSize} parameters, efficient variant — trained for lower compute while keeping quality high`,
          tone: 'blue',
        }
      : {
          label: f.paramSize,
          tooltip: `${f.paramSize} parameters — larger models generally give better answers but need more memory`,
          tone: 'blue',
        })
  }

  if (f.instructionTuned) {
    chips.push({
      label: 'Chat-tuned',
      tooltip: 'Instruction-tuned — fine-tuned to follow chat and task prompts. If absent, the model just continues text.',
      tone: 'gray',
    })
  }

  if (f.cloud) {
    chips.push({
      label: 'Cloud',
      tooltip: 'Runs on Ollama\'s servers — no local GPU/disk needed, but requires an Ollama account',
      tone: 'cyan',
    })
  }

  if (f.qat) {
    chips.push({
      label: 'QAT (quality-retained)',
      tooltip: 'Quantization-aware training — the model was trained expecting to be quantized, so quality stays high even at low bit counts',
      tone: 'green',
      recommended: true,
    })
  }

  if (f.quantization) {
    // Re-parse quant from raw tag to get structured fields for colour/recommendation
    const seg = tag.toLowerCase().split('-').find((s) => /^q\d/.test(s))
    if (seg) {
      const m = seg.match(/^q(\d+)(?:_([klm0-9])(?:_([sml]))?)?$/i)
      if (m) {
        chips.push(quantChip(Number(m[1]), m[2] || null, m[3] || null))
      }
    }
  }

  if (f.precision) {
    chips.push({
      label: f.precision,
      tooltip: `${f.precision} — full precision, no compression. Highest quality but largest size on disk.`,
      tone: 'purple',
    })
  }

  if (f.embedding) {
    chips.push({
      label: 'Embedding',
      tooltip: 'Embedding model — produces vectors for search/similarity, not chat responses',
      tone: 'purple',
    })
  }

  return chips
}

/**
 * Build a verbose tooltip/title string for a tag.
 * Explains each component in full.
 */
export function explainTag(tag: string): string {
  const f = parseTag(tag)
  const lines: string[] = []

  if (f.paramSize) {
    lines.push(f.efficient
      ? `${f.paramSize} params (efficient variant — trained for lower compute)`
      : `${f.paramSize} parameters`)
  }
  if (f.instructionTuned) lines.push('Instruction-tuned — follows chat/task instructions')
  if (f.cloud) lines.push('Cloud-hosted — runs on Ollama servers, not locally')
  if (f.qat) lines.push('QAT — trained with quantization in mind, retains quality at low bits')
  if (f.quantization) {
    lines.push(`${f.quantization} quantization — weights compressed for smaller size`)
  }
  if (f.precision) lines.push(`${f.precision} — full precision (no quantization)`)
  if (f.embedding) lines.push('Embedding model — produces vectors, not chat')

  return lines.length > 0 ? lines.join('\n') : tag
}
