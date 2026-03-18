import gateway from './GatewayService'
import type { PairingRequest } from '@/types'

export async function listPairingRequests(): Promise<PairingRequest[]> {
  try {
    const result = await gateway.request<{ requests?: PairingRequest[] }>('device.pair.list', {})
    return result?.requests ?? []
  } catch (error) {
    console.error('[PairingService] Failed to list pairing requests:', error)
    return []
  }
}

export async function approvePairing(requestId: string): Promise<boolean> {
  try {
    await gateway.request('device.pair.approve', { requestId })
    return true
  } catch (error) {
    console.error('[PairingService] Failed to approve pairing:', error)
    return false
  }
}

export async function rejectPairing(requestId: string): Promise<boolean> {
  try {
    await gateway.request('device.pair.reject', { requestId })
    return true
  } catch (error) {
    console.error('[PairingService] Failed to reject pairing:', error)
    return false
  }
}
