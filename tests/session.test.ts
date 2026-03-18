/**
 * Session service: patchSession validation and error handling.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { patchSession } from '@/services/SessionService'
import gateway from '@/services/GatewayService'

describe('patchSession', () => {
  beforeEach(() => {
    vi.spyOn(gateway, 'request').mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns error when session key is empty', async () => {
    const result = await patchSession('', { model: 'some-model' })
    expect(result.success).toBe(false)
    expect(result.error?.message).toBe('Session key is required')
    expect(gateway.request).not.toHaveBeenCalled()
  })

  it('returns error when session key is whitespace only', async () => {
    const result = await patchSession('   ', { model: 'some-model' })
    expect(result.success).toBe(false)
    expect(result.error?.message).toBe('Session key is required')
    expect(gateway.request).not.toHaveBeenCalled()
  })

  it('calls gateway sessions.patch with key and model when session key is valid', async () => {
    const result = await patchSession('agent:main:abc-123', { model: 'minimax/M2' })
    expect(result.success).toBe(true)
    expect(gateway.request).toHaveBeenCalledWith('sessions.patch', {
      key: 'agent:main:abc-123',
      model: 'minimax/M2',
    })
  })

  it('trims session key when calling gateway', async () => {
    await patchSession('  agent:main:key  ', { model: 'x' })
    expect(gateway.request).toHaveBeenCalledWith('sessions.patch', {
      key: 'agent:main:key',
      model: 'x',
    })
  })

  it('returns error when gateway throws', async () => {
    vi.mocked(gateway.request).mockRejectedValue(new Error('Network error'))
    const result = await patchSession('valid-key', { model: 'm1' })
    expect(result.success).toBe(false)
    expect(result.error?.message).toBe('Network error')
  })
})
