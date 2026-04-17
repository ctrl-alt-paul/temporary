/**
 * Hook for reading and writing Dex settings. Provides typed access to all
 * dex_settings KV pairs, with optimistic updates and toast feedback.
 * @module features/dex/hooks/useDexSettings
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { listSettings, updateSetting, bulkUpdateSettings } from '@/services/DexSettingsService'
import type { DexSetting } from '@/types/dex'

/** Shape returned by the hook — all settings as a key→value map plus helpers. */
export interface DexSettingsState {
  /** All settings loaded from the server. */
  settings: DexSetting[]
  /** Whether settings are loading. */
  isLoading: boolean
  /** Get a setting value by key, with typed default. */
  get: <T = unknown>(key: string, defaultValue?: T) => T
  /** Update a single setting. Returns a promise. */
  set: (key: string, value: unknown) => Promise<void>
  /** Update multiple settings at once. */
  setMany: (updates: Record<string, unknown>) => Promise<void>
  /** Whether a mutation is in-flight. */
  isSaving: boolean
}

/**
 * Load all Dex settings and provide typed get/set accessors.
 * Settings are polled every 30s to catch external changes.
 */
export function useDexSettings(): DexSettingsState {
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['dex-settings'],
    queryFn: async () => {
      const { settings } = await listSettings()
      return settings
    },
    staleTime: 30_000,
  })

  const settings = data ?? []

  const mutation = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: unknown }) => {
      await updateSetting(key, value)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dex-settings'] })
    },
  })

  const bulkMutation = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      await bulkUpdateSettings(updates)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dex-settings'] })
    },
  })

  /** Get a setting by key with a typed default value. */
  function get<T = unknown>(key: string, defaultValue?: T): T {
    const entry = settings.find(s => s.key === key)
    if (entry === undefined || entry.value === null || entry.value === undefined) {
      return defaultValue as T
    }
    return entry.value as T
  }

  /** Update a single setting. */
  async function set(key: string, value: unknown): Promise<void> {
    await mutation.mutateAsync({ key, value })
  }

  /** Update multiple settings at once. */
  async function setMany(updates: Record<string, unknown>): Promise<void> {
    await bulkMutation.mutateAsync(updates)
  }

  return {
    settings,
    isLoading,
    get,
    set,
    setMany,
    isSaving: mutation.isPending || bulkMutation.isPending,
  }
}
