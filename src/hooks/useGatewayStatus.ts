import { useState, useEffect } from 'react'
import { gateway } from '@/services'

/** Returns current gateway connection status. Use enabled: isConnected in useQuery so requests run only after connect. */
export function useGatewayStatus() {
  const [status, setStatus] = useState(gateway.status)

  useEffect(() => {
    setStatus(gateway.status)
    const unsubscribe = gateway.onStatusChange(setStatus)
    return unsubscribe
  }, [])

  return { status, isConnected: status === 'connected' }
}
