/**
 * Browser device identity for OpenClaw gateway auth.
 * Generates and persists an Ed25519 keypair; signs connect.challenge nonce.
 * Payload format matches OpenClaw/Project-Studio: "v2|deviceId|clientId|clientMode|role|scopes|signedAtMs|token|nonce"
 */

const STORAGE_KEY = 'mission_control_device_identity'
const SCOPE_LIST = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']

export interface DeviceIdentityFields {
  id: string
  publicKey: string
  signature: string
  signedAt: number
  nonce: string
}

function base64UrlEncode(bytes: ArrayBuffer): string {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(bytes)))
  return b64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function base64UrlDecode(str: string): Uint8Array {
  const base64 = str.replaceAll('-', '+').replaceAll('_', '/')
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function hexEncode(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(data: ArrayBuffer): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', data)
}

/** Get or create Ed25519 keypair; persist private key in localStorage. */
async function getOrCreateKeyPair(): Promise<{ deviceId: string; publicKeyB64: string; privateKey: CryptoKey }> {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
  if (stored) {
    try {
      const { privateKeyJwk } = JSON.parse(stored) as { privateKeyJwk?: JsonWebKey }
      if (!privateKeyJwk?.x) throw new Error('Missing jwk or x')
      const privateKey = await crypto.subtle.importKey(
        'jwk',
        privateKeyJwk,
        { name: 'Ed25519' },
        false,
        ['sign']
      )
      const raw = base64UrlDecode(privateKeyJwk.x)
      const deviceId = hexEncode(await sha256(new Uint8Array(raw).buffer))
      return { deviceId, publicKeyB64: privateKeyJwk.x, privateKey }
    } catch {
      console.warn('[DeviceIdentity] Failed to load stored key, regenerating')
    }
  }

  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign']
  )
  const publicKeyRaw = await crypto.subtle.exportKey('raw', publicKey)
  const deviceId = hexEncode(await sha256(publicKeyRaw))
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', publicKey)
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', privateKey)
  const publicKeyB64 = (publicKeyJwk as { x?: string }).x ?? base64UrlEncode(publicKeyRaw)
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, privateKeyJwk }))
  }
  return { deviceId, publicKeyB64, privateKey }
}

/**
 * Build device auth payload and sign; return fields for connect frame.
 * Matches OpenClaw gateway expectation: payload "v2|deviceId|...|signedAtMs|token|nonce", Ed25519 signature.
 */
export async function signChallenge(
  nonce: string,
  token: string,
  clientId: string = 'openclaw-control-ui',
  clientMode: string = 'webchat',
  role: string = 'operator',
  scopes: string[] = SCOPE_LIST
): Promise<DeviceIdentityFields | null> {
  if (typeof crypto?.subtle?.digest === 'undefined' || typeof crypto?.subtle?.sign === 'undefined') {
    return null
  }
  try {
    const { deviceId, publicKeyB64, privateKey } = await getOrCreateKeyPair()
    const signedAt = Date.now()
    const payload = ['v2', deviceId, clientId, clientMode, role, scopes.join(','), String(signedAt), token, nonce].join(
      '|'
    )
    const payloadBytes = new TextEncoder().encode(payload)
    const signature = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, payloadBytes)
    return {
      id: deviceId,
      publicKey: publicKeyB64,
      signature: base64UrlEncode(signature),
      signedAt,
      nonce,
    }
  } catch (err) {
    console.error('[DeviceIdentity] signChallenge failed:', err)
    return null
  }
}
