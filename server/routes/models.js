/**
 * Models route — list configured AI models from openclaw.json.
 * @module server/routes/models
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/models', (req, res) => {
    try {
      const configPath = join(homedir(), '.openclaw', 'openclaw.json')
      const config = JSON.parse(readFileSync(configPath, 'utf8'))
      const providers = config?.models?.providers || {}
      const models = []
      for (const [provName, prov] of Object.entries(providers)) {
        for (const m of (prov.models || [])) {
          models.push({ id: `${provName}/${m.id}`, name: m.name || m.id, provider: provName })
        }
      }
      res.json(200, { models })
    } catch {
      res.json(200, { models: [] })
    }
  })
}
