/**
 * Device identity for OpenClaw gateway auth (Node).
 * Persists Ed25519 keypair; signs connect.challenge. Matches OpenClaw/Project-Studio format.
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const IDENTITY_FILENAME = 'openclaw-device.json'
const DEFAULT_SCOPES = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']

let cachedIdentity = null

function base64UrlEncode(buf) {
  return buf.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function derivePublicKeyRaw(publicKeyPem) {
  const key = crypto.createPublicKey(publicKeyPem)
  const spki = key.export({ type: 'spki', format: 'der' })
  if (spki.length === ED25519_SPKI_PREFIX.length + 32 &&
      spki.subarray(0, ED25519_SPKI_PREFIX.length).equals(ED25519_SPKI_PREFIX)) {
    return spki.subarray(ED25519_SPKI_PREFIX.length)
  }
  return spki
}

function fingerprintPublicKey(publicKeyPem) {
  const raw = derivePublicKeyRaw(publicKeyPem)
  return crypto.createHash('sha256').update(raw).digest('hex')
}

function getDataDir() {
  return path.join(__dirname, 'data')
}

export function getOrCreateIdentity() {
  if (cachedIdentity) return cachedIdentity
  const dataDir = getDataDir()
  const filePath = path.join(dataDir, IDENTITY_FILENAME)

  if (fs.existsSync(filePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      if (raw.version === 1 && raw.deviceId && raw.publicKeyPem && raw.privateKeyPem) {
        const derivedId = fingerprintPublicKey(raw.publicKeyPem)
        if (derivedId !== raw.deviceId) raw.deviceId = derivedId
        cachedIdentity = raw
        return raw
      }
    } catch {}
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const deviceId = fingerprintPublicKey(publicKeyPem)
  const identity = { version: 1, deviceId, publicKeyPem, privateKeyPem, createdAtMs: Date.now() }
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(filePath, JSON.stringify(identity, null, 2) + '\n', 'utf-8')
  cachedIdentity = identity
  return identity
}

function buildDeviceAuthPayload(deviceId, params, signedAtMs) {
  const scopes = (params.scopes || DEFAULT_SCOPES).join(',')
  const token = params.token ?? ''
  return ['v2', deviceId, params.clientId, params.clientMode, params.role, scopes, String(signedAtMs), token, params.nonce].join('|')
}

export function signChallenge(nonce, token, clientId = 'openclaw-control-ui', clientMode = 'webchat', role = 'operator', scopes = DEFAULT_SCOPES) {
  const identity = getOrCreateIdentity()
  const privateKey = crypto.createPrivateKey(identity.privateKeyPem)
  const signedAt = Date.now()
  const payload = buildDeviceAuthPayload(identity.deviceId, { nonce, token, clientId, clientMode, role, scopes }, signedAt)
  const sig = crypto.sign(null, Buffer.from(payload, 'utf-8'), privateKey)
  const publicKeyRaw = derivePublicKeyRaw(identity.publicKeyPem)
  return {
    id: identity.deviceId,
    publicKey: base64UrlEncode(publicKeyRaw),
    signature: base64UrlEncode(sig),
    signedAt,
    nonce,
  }
}
