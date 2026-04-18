/**
 * Telegram message delivery via OC CLI.
 * Routes through `openclaw message send --channel telegram` so the Bot token
 * lives only in OC — PS never touches Telegram API directly.
 *
 * Spec: docs/dex/09c-telegram.md
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as settingsService from './dex/settingsService.js'
import { shouldHoldForQuietHours } from './notifications/quietHoursUtil.js'

const execAsync = promisify(execFile)
const DEFAULT_CHAT_ID = '6869966788'

/**
 * Send a notification to Telegram via OC CLI.
 * @param {Object} opts
 * @param {string} opts.title
 * @param {string} [opts.body]
 * @param {'info'|'warn'|'error'|'critical'} [opts.severity='info']
 * @param {string} [opts.deep_link]
 * @param {string} [opts.project_name]
 * @param {Array<Array<{text:string, url?:string}>>} [opts.buttons]
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function sendNotification(opts) {
  // Belt-and-braces quiet-hours enforcement. The dispatcher already holds
  // notifications during quiet hours, but direct callers (heartbeat
  // summaries, completion-report push, ad-hoc digest, etc.) bypassed the
  // check — Paul saw Telegram alerts overnight despite configuring
  // quiet hours (Gloworm bug 17). Critical severity still gets through.
  if (shouldHoldForQuietHours(opts.severity)) {
    return { ok: false, error: 'held_for_quiet_hours' }
  }

  const chatId = settingsService.get('telegram_chat_id', DEFAULT_CHAT_ID)
  const psUrl = settingsService.get('ps_public_url', 'https://openclaw-linux-gui.tail14d082.ts.net:9090')

  const emoji = { info: 'ℹ️', warn: '⚠️', error: '❌', critical: '🚨' }[opts.severity || 'info'] || 'ℹ️'
  const lines = [`${emoji} ${opts.title}`]
  if (opts.body) lines.push('', truncate(opts.body, 3500))
  if (opts.project_name) lines.push('', `Project: ${opts.project_name}`)
  if (opts.deep_link) lines.push('', `View in PS: ${psUrl}${opts.deep_link}`)

  const message = lines.join('\n')

  const args = ['message', 'send', '--channel', 'telegram', '--target', chatId, '--message', message]

  if (opts.buttons && opts.buttons.length > 0) {
    // Add URL for deep-link buttons (view-in-app)
    const buttonRows = opts.buttons.map(row =>
      row.map(btn => btn.url ? btn : { ...btn, url: `${psUrl}${btn.deep_link || '/notifications'}` })
    )
    args.push('--buttons', JSON.stringify(buttonRows))
  }

  try {
    await execAsync('openclaw', args, { timeout: 15_000 })
    return { ok: true }
  } catch (err) {
    console.error('[Telegram] send failed:', err.message?.slice(0, 200))
    return { ok: false, error: err.message }
  }
}

/**
 * Send the daily digest as a Telegram message.
 * @param {string} digestMarkdown
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function sendDigest(digestMarkdown) {
  // Digests are informational, so they defer during quiet hours too.
  if (shouldHoldForQuietHours('info')) {
    return { ok: false, error: 'held_for_quiet_hours' }
  }
  const chatId = settingsService.get('telegram_chat_id', DEFAULT_CHAT_ID)
  try {
    await execAsync('openclaw', [
      'message', 'send', '--channel', 'telegram', '--target', chatId,
      '--message', truncate(digestMarkdown, 4000),
    ], { timeout: 15_000 })
    return { ok: true }
  } catch (err) {
    console.error('[Telegram] digest send failed:', err.message?.slice(0, 200))
    return { ok: false, error: err.message }
  }
}

/** @param {string} s @param {number} max */
function truncate(s, max) {
  return s.length > max ? s.slice(0, max - 3) + '...' : s
}
