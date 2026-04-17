/**
 * Dex Settings service — typed API wrappers for the dex_settings KV store.
 * Used by the /dex/settings page (10 tabs, ~37 configurable values).
 * @module services/DexSettingsService
 */
import { fetchJson } from '@/services/apiClient'
import type { DexSetting } from '@/types/dex'

/** List all settings with schema metadata. */
export async function listSettings(): Promise<{ settings: DexSetting[] }> {
  return fetchJson('/dex/settings')
}

/** Get a single setting by key. */
export async function getSetting(key: string): Promise<{ key: string; value: unknown }> {
  return fetchJson(`/dex/settings/${key}`)
}

/** Update a single setting. */
export async function updateSetting(key: string, value: unknown): Promise<void> {
  await fetchJson(`/dex/settings/${key}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  })
}

/** Bulk-update multiple settings. */
export async function bulkUpdateSettings(settings: Record<string, unknown>): Promise<void> {
  await fetchJson('/dex/settings', {
    method: 'PUT',
    body: JSON.stringify({ settings }),
  })
}
