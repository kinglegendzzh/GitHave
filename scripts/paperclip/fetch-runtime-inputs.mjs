import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  canonicalRuntimeInputLockDigest,
  selectRuntimeInput,
  validateRuntimeInputLock
} from '../../src/main/paperclip/runtimeInputLock.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const MAX_RESPONSE_BYTES = 1024 * 1024 * 1024
const TARGET_PATTERN = /^(darwin|win32|linux)-(x64|arm64)$/

export class RuntimeInputFetchError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeInputFetchError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeInputFetchError(code, message)
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha512Integrity(bytes) {
  return `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`
}

function assertBuffer(value, label) {
  if (!Buffer.isBuffer(value)) {
    fail('RUNTIME_INPUT_TRANSPORT_INVALID', `${label} did not return bytes`)
  }
}

function targetName(target) {
  return `${target.platform}-${target.arch}`
}

function validateLockForFetch(lock) {
  try {
    return validateRuntimeInputLock(lock)
  } catch (error) {
    if (
      error?.code === 'INVALID_RUNTIME_INPUT_LOCK' &&
      /(?:registrySignature|node\.signature|publicKey)/.test(error.message)
    ) {
      fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'Runtime input signature lock is invalid')
    }
    throw error
  }
}

export function cachePathForDigest(cacheRoot, digest) {
  if (typeof cacheRoot !== 'string' || cacheRoot.length === 0 || !SHA256_PATTERN.test(digest)) {
    fail('RUNTIME_INPUT_CACHE_PATH_INVALID', 'Cache root or digest is invalid')
  }
  return path.join(cacheRoot, 'sha256', digest.slice(0, 2), digest)
}

function keyringUrl(signature) {
  const keyring = signature.keyring
  return `https://raw.githubusercontent.com/nodejs/release-keys/${keyring.commit}/${keyring.path}`
}

export function buildRuntimeInputDownloadPlan(lock, target, { cacheRoot } = {}) {
  const validated = validateLockForFetch(lock)
  const input = selectRuntimeInput(validated, target)
  const entries = [
    ['node:artifact', input.node.url, input.node.sha256, 'application/octet-stream'],
    [
      'node:checksums',
      input.node.signature.checksumsUrl,
      input.node.signature.checksumsSha256,
      'text/plain'
    ],
    [
      'node:signature',
      input.node.signature.url,
      input.node.signature.sha256,
      'application/octet-stream'
    ],
    [
      'node:keyring',
      keyringUrl(input.node.signature),
      input.node.signature.keyring.sha256,
      'application/pgp-keys'
    ],
    ['pnpm:artifact', input.pnpm.url, input.pnpm.sha256, 'application/octet-stream'],
    [
      'pnpm:metadata',
      input.pnpm.registrySignature.metadataUrl,
      input.pnpm.registrySignature.metadataSha256,
      'application/json'
    ],
    ['postgres:artifact', input.postgres.url, input.postgres.sha256, 'application/octet-stream'],
    [
      'postgres:metadata',
      input.postgres.registrySignature.metadataUrl,
      input.postgres.registrySignature.metadataSha256,
      'application/json'
    ]
  ]
  return entries.map(([id, url, digest, accept]) => ({
    id,
    url,
    sha256: digest,
    accept,
    cachePath: cachePathForDigest(cacheRoot, digest)
  }))
}

function readAndVerifyCache(entry) {
  if (!fs.existsSync(entry.cachePath)) {
    fail('RUNTIME_INPUT_CACHE_MISS', `Verified runtime input cache is missing ${entry.id}`)
  }
  const bytes = fs.readFileSync(entry.cachePath)
  if (sha256(bytes) !== entry.sha256) {
    fail('RUNTIME_INPUT_CACHE_TAMPERED', `Verified runtime input cache drifted for ${entry.id}`)
  }
  return bytes
}

function writeCacheAtomically(entry, bytes) {
  if (fs.existsSync(entry.cachePath)) {
    readAndVerifyCache(entry)
    return
  }
  const directory = path.dirname(entry.cachePath)
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const temporaryPath = path.join(
    directory,
    `.${entry.sha256}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`
  )
  let descriptor
  try {
    descriptor = fs.openSync(temporaryPath, 'wx', 0o600)
    fs.writeFileSync(descriptor, bytes)
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined
    fs.renameSync(temporaryPath, entry.cachePath)
    const directoryDescriptor = fs.openSync(directory, 'r')
    try {
      fs.fsyncSync(directoryDescriptor)
    } finally {
      fs.closeSync(directoryDescriptor)
    }
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
    if (fs.existsSync(temporaryPath)) fs.rmSync(temporaryPath)
  }
}

async function acquireOnline(entry, transport) {
  if (!transport || typeof transport.get !== 'function') {
    fail('RUNTIME_INPUT_TRANSPORT_INVALID', 'Online mode requires the closed HTTPS transport')
  }
  const response = await transport.get(entry.url, {
    redirect: 'manual',
    accept: entry.accept
  })
  if (!response || !Number.isInteger(response.statusCode)) {
    fail('RUNTIME_INPUT_TRANSPORT_INVALID', 'Runtime input transport returned an invalid response')
  }
  if (response.statusCode >= 300 && response.statusCode < 400) {
    fail('RUNTIME_INPUT_REDIRECT_FORBIDDEN', `Redirect forbidden for ${entry.id}`)
  }
  if (response.statusCode !== 200) {
    fail('RUNTIME_INPUT_DOWNLOAD_FAILED', `Runtime input download failed for ${entry.id}`)
  }
  assertBuffer(response.body, entry.id)
  if (sha256(response.body) !== entry.sha256) {
    fail('RUNTIME_INPUT_DIGEST_MISMATCH', `Runtime input digest mismatch for ${entry.id}`)
  }
  writeCacheAtomically(entry, response.body)
  return response.body
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} metadata is not exact JSON`)
  }
}

function verifyPublisher(metadata, publisher, label) {
  const match = /^(.+) <([^>]+)>$/.exec(publisher)
  if (!match || !Array.isArray(metadata.maintainers)) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} publisher evidence is missing`)
  }
  const found = metadata.maintainers.some(
    (maintainer) => maintainer && maintainer.name === match[1] && maintainer.email === match[2]
  )
  if (!found) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} publisher identity drifted`)
  }
}

function verifyRegistryArtifact(record, artifactBytes, metadataBytes, label) {
  const metadata = parseJson(metadataBytes, label)
  const packageName = record.packageName ?? 'pnpm'
  const version = record.packageVersion ?? record.version
  const signatureRecord = record.registrySignature
  const signature = Array.isArray(metadata?.dist?.signatures)
    ? metadata.dist.signatures.find(
        (candidate) =>
          candidate?.keyid === signatureRecord.keyId && candidate?.sig === signatureRecord.signature
      )
    : undefined
  if (
    metadata?.name !== packageName ||
    metadata?.version !== version ||
    metadata?.dist?.tarball !== record.url ||
    typeof metadata?.dist?.integrity !== 'string' ||
    !signature
  ) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} signed metadata binding drifted`)
  }
  const integrity = sha512Integrity(artifactBytes)
  if (
    integrity !== metadata.dist.integrity ||
    ('integrity' in record && integrity !== record.integrity)
  ) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} artifact integrity drifted`)
  }
  verifyPublisher(metadata, record.publisher, label)
  const signedMessage = `${packageName}@${version}:${integrity}`
  let valid = false
  try {
    valid = crypto.verify(
      'sha256',
      Buffer.from(signedMessage),
      signatureRecord.publicKey,
      Buffer.from(signatureRecord.signature, 'base64')
    )
  } catch {
    valid = false
  }
  if (!valid) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `${label} registry signature is invalid`)
  }
}

function parseChecksumFile(bytes, artifact, expectedDigest) {
  const matches = bytes
    .toString('utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => /^([a-f0-9]{64}) {2}([^/\\]+)$/.exec(line))
    .filter((match) => match && match[2] === artifact)
  if (matches.length !== 1 || matches[0][1] !== expectedDigest) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'Node checksum does not bind the locked artifact')
  }
}

function decodeArmor(value, expectedType) {
  if (Buffer.isBuffer(value) && !value.subarray(0, 16).toString().startsWith('-----BEGIN PGP')) {
    return value
  }
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : value
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const begin = `-----BEGIN PGP ${expectedType}-----`
  const end = `-----END PGP ${expectedType}-----`
  if (lines[0] !== begin || !lines.includes(end)) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `OpenPGP ${expectedType} armor is invalid`)
  }
  let index = 1
  while (index < lines.length && lines[index] !== '') index += 1
  index += 1
  const encoded = []
  for (; index < lines.length && lines[index] !== end; index += 1) {
    if (!lines[index].startsWith('=')) encoded.push(lines[index])
  }
  try {
    return Buffer.from(encoded.join(''), 'base64')
  } catch {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', `OpenPGP ${expectedType} armor is invalid`)
  }
}

function packetLength(bytes, offset, oldFormatLengthType) {
  if (oldFormatLengthType !== undefined) {
    const size = [1, 2, 4][oldFormatLengthType]
    if (!size) return { length: bytes.length - offset, offset }
    if (offset + size > bytes.length)
      fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet truncated')
    return { length: bytes.readUIntBE(offset, size), offset: offset + size }
  }
  const first = bytes[offset]
  if (first === undefined) fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet truncated')
  if (first < 192) return { length: first, offset: offset + 1 }
  if (first < 224) {
    if (offset + 1 >= bytes.length)
      fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet truncated')
    return {
      length: (first - 192) * 256 + bytes[offset + 1] + 192,
      offset: offset + 2
    }
  }
  if (first === 255) {
    if (offset + 4 >= bytes.length)
      fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet truncated')
    return { length: bytes.readUInt32BE(offset + 1), offset: offset + 5 }
  }
  fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP partial packets are forbidden')
}

function parsePackets(bytes) {
  const packets = []
  let offset = 0
  while (offset < bytes.length) {
    const header = bytes[offset]
    if ((header & 0x80) === 0)
      fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet header is invalid')
    offset += 1
    const newFormat = (header & 0x40) !== 0
    const tag = newFormat ? header & 0x3f : (header >> 2) & 0x0f
    const length = packetLength(bytes, offset, newFormat ? undefined : header & 0x03)
    offset = length.offset
    const end = offset + length.length
    if (end > bytes.length) fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP packet truncated')
    packets.push({ tag, body: bytes.subarray(offset, end) })
    offset = end
  }
  return packets
}

function readMpi(bytes, offset) {
  if (offset + 2 > bytes.length) fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP MPI truncated')
  const bits = bytes.readUInt16BE(offset)
  const size = Math.ceil(bits / 8)
  const start = offset + 2
  const end = start + size
  if (end > bytes.length) fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'OpenPGP MPI truncated')
  return { bytes: bytes.subarray(start, end), offset: end }
}

function base64Url(bytes) {
  return bytes.toString('base64url')
}

function parseRsaPublicKey(publicKeyBytes, expectedFingerprint) {
  const packet = parsePackets(decodeArmor(publicKeyBytes, 'PUBLIC KEY BLOCK')).find(
    (candidate) => candidate.tag === 6
  )
  if (!packet || packet.body[0] !== 4 || ![1, 2, 3].includes(packet.body[5])) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'Node release key is not a supported RSA v4 key')
  }
  const prefix = Buffer.alloc(3)
  prefix[0] = 0x99
  prefix.writeUInt16BE(packet.body.length, 1)
  const fingerprint = crypto
    .createHash('sha1')
    .update(prefix)
    .update(packet.body)
    .digest('hex')
    .toUpperCase()
  if (fingerprint !== expectedFingerprint) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'Node release key fingerprint drifted')
  }
  const modulus = readMpi(packet.body, 6)
  const exponent = readMpi(packet.body, modulus.offset)
  return {
    fingerprint,
    modulusBytes: modulus.bytes.length,
    key: crypto.createPublicKey({
      key: { kty: 'RSA', n: base64Url(modulus.bytes), e: base64Url(exponent.bytes) },
      format: 'jwk'
    })
  }
}

function canonicalSignedText(bytes) {
  return Buffer.from(bytes.toString('utf8').replace(/\r?\n/g, '\r\n'))
}

export async function verifyOpenPgpDetachedSignature({
  checksums,
  signature,
  publicKey,
  expectedFingerprint
}) {
  try {
    const rsa = parseRsaPublicKey(publicKey, expectedFingerprint)
    const packet = parsePackets(decodeArmor(signature, 'SIGNATURE')).find(
      (candidate) => candidate.tag === 2
    )
    const body = packet?.body
    if (!body || body[0] !== 4 || body[2] !== 1 || body[3] !== 8) {
      return { valid: false, fingerprint: rsa.fingerprint }
    }
    const signatureType = body[1]
    if (![0, 1].includes(signatureType)) return { valid: false, fingerprint: rsa.fingerprint }
    const hashedSubpacketLength = body.readUInt16BE(4)
    const hashedEnd = 6 + hashedSubpacketLength
    if (hashedEnd + 2 > body.length) return { valid: false, fingerprint: rsa.fingerprint }
    const unhashedLength = body.readUInt16BE(hashedEnd)
    const digestPrefixOffset = hashedEnd + 2 + unhashedLength
    if (digestPrefixOffset + 4 > body.length) return { valid: false, fingerprint: rsa.fingerprint }
    const signatureMpi = readMpi(body, digestPrefixOffset + 2)
    if (signatureMpi.offset !== body.length) return { valid: false, fingerprint: rsa.fingerprint }
    const hashedHeader = body.subarray(0, hashedEnd)
    const trailer = Buffer.alloc(6)
    trailer[0] = 4
    trailer[1] = 0xff
    trailer.writeUInt32BE(hashedHeader.length, 2)
    const signedBytes = signatureType === 1 ? canonicalSignedText(checksums) : checksums
    const digest = crypto
      .createHash('sha256')
      .update(signedBytes)
      .update(hashedHeader)
      .update(trailer)
      .digest()
    if (!digest.subarray(0, 2).equals(body.subarray(digestPrefixOffset, digestPrefixOffset + 2))) {
      return { valid: false, fingerprint: rsa.fingerprint }
    }
    const paddedSignature = Buffer.alloc(rsa.modulusBytes)
    signatureMpi.bytes.copy(paddedSignature, rsa.modulusBytes - signatureMpi.bytes.length)
    const valid = crypto.verify(
      'sha256',
      Buffer.concat([signedBytes, hashedHeader, trailer]),
      { key: rsa.key, padding: crypto.constants.RSA_PKCS1_PADDING },
      paddedSignature
    )
    return { valid, fingerprint: rsa.fingerprint }
  } catch (error) {
    if (error instanceof RuntimeInputFetchError) throw error
    return { valid: false, fingerprint: expectedFingerprint }
  }
}

async function verifySignatures(input, resources, verifyOpenPgp) {
  parseChecksumFile(resources.get('node:checksums'), input.node.artifact, input.node.sha256)
  const nodeSignature = await verifyOpenPgp({
    checksums: resources.get('node:checksums'),
    signature: resources.get('node:signature'),
    publicKey: resources.get('node:keyring'),
    expectedFingerprint: input.node.signature.signerFingerprint
  })
  if (
    !nodeSignature ||
    nodeSignature.valid !== true ||
    nodeSignature.fingerprint !== input.node.signature.signerFingerprint
  ) {
    fail('RUNTIME_INPUT_SIGNATURE_INVALID', 'Node detached signature is invalid')
  }
  verifyRegistryArtifact(
    input.pnpm,
    resources.get('pnpm:artifact'),
    resources.get('pnpm:metadata'),
    'pnpm'
  )
  verifyRegistryArtifact(
    input.postgres,
    resources.get('postgres:artifact'),
    resources.get('postgres:metadata'),
    'postgres'
  )
}

export async function fetchRuntimeInputs({
  lock,
  target,
  cacheRoot,
  mode,
  transport = createHttpsTransport(),
  verifyOpenPgp = verifyOpenPgpDetachedSignature
}) {
  if (!['online', 'offline'].includes(mode)) {
    fail('RUNTIME_INPUT_MODE_INVALID', 'Runtime input fetch mode must be online or offline')
  }
  const validated = validateLockForFetch(lock)
  const input = selectRuntimeInput(validated, target)
  const plan = buildRuntimeInputDownloadPlan(validated, target, { cacheRoot })
  const resources = new Map()
  for (const entry of plan) {
    const bytes =
      mode === 'online' ? await acquireOnline(entry, transport) : readAndVerifyCache(entry)
    resources.set(entry.id, bytes)
  }
  await verifySignatures(input, resources, verifyOpenPgp)
  return {
    schemaVersion: 1,
    status: 'verified',
    mode,
    target: targetName(target),
    runtimeInputLockDigest: canonicalRuntimeInputLockDigest(validated),
    resources: plan.map((entry) => ({
      id: entry.id,
      sha256: entry.sha256,
      cacheKey: `sha256/${entry.sha256.slice(0, 2)}/${entry.sha256}`
    }))
  }
}

export function createHttpsTransport() {
  return {
    get(url, options = {}) {
      if (options.redirect !== 'manual') {
        fail('RUNTIME_INPUT_TRANSPORT_INVALID', 'Runtime input redirects must remain manual')
      }
      return new Promise((resolve, reject) => {
        const request = https.get(
          url,
          {
            headers: {
              accept: options.accept,
              'user-agent': 'githave-paperclip-fetch/1'
            }
          },
          (response) => {
            const chunks = []
            let size = 0
            response.on('data', (chunk) => {
              size += chunk.length
              if (size > MAX_RESPONSE_BYTES) {
                request.destroy(
                  new RuntimeInputFetchError(
                    'RUNTIME_INPUT_RESPONSE_TOO_LARGE',
                    'Runtime input response exceeded the closed byte limit'
                  )
                )
                return
              }
              chunks.push(chunk)
            })
            response.on('end', () => {
              resolve({
                statusCode: response.statusCode,
                headers: response.headers,
                body: Buffer.concat(chunks)
              })
            })
          }
        )
        request.setTimeout(60_000, () => {
          request.destroy(
            new RuntimeInputFetchError(
              'RUNTIME_INPUT_DOWNLOAD_TIMEOUT',
              'Runtime input download timed out'
            )
          )
        })
        request.on('error', reject)
      })
    }
  }
}

function parseCliArguments(argv) {
  const parsed = {
    lock: 'config/paperclip-runtime-inputs.lock.json',
    cache: '.cache/paperclip/runtime-inputs'
  }
  for (const argument of argv) {
    if (argument.startsWith('--platform=')) {
      parsed.platform = argument.slice('--platform='.length)
    } else if (argument.startsWith('--arch=')) {
      parsed.arch = argument.slice('--arch='.length)
    } else if (argument.startsWith('--mode=')) {
      parsed.mode = argument.slice('--mode='.length)
    } else if (argument === '--verify-cache') {
      parsed.verifyCache = true
    } else if (argument.startsWith('--cache=')) parsed.cache = argument.slice('--cache='.length)
    else if (argument.startsWith('--lock=')) parsed.lock = argument.slice('--lock='.length)
    else fail('RUNTIME_INPUT_CLI_INVALID', 'Unknown runtime input fetch argument')
  }
  const targetName = `${parsed.platform ?? ''}-${parsed.arch ?? ''}`
  if (
    !TARGET_PATTERN.test(targetName) ||
    !['online', 'offline'].includes(parsed.mode) ||
    (parsed.mode === 'online' && parsed.verifyCache === true) ||
    (parsed.mode === 'offline' && parsed.verifyCache !== true) ||
    typeof parsed.cache !== 'string' ||
    parsed.cache.length === 0
  ) {
    fail(
      'RUNTIME_INPUT_CLI_INVALID',
      'Expected --platform=<platform> --arch=<arch> --mode=online, or offline with --verify-cache'
    )
  }
  return { ...parsed, target: { platform: parsed.platform, arch: parsed.arch } }
}

async function main() {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const arguments_ = parseCliArguments(process.argv.slice(2))
  const lockPath = path.resolve(repositoryRoot, arguments_.lock)
  const cacheRoot = path.resolve(repositoryRoot, arguments_.cache)
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const report = await fetchRuntimeInputs({
    lock,
    target: arguments_.target,
    cacheRoot,
    mode: arguments_.mode
  })
  process.stdout.write(`${JSON.stringify(report)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'RUNTIME_INPUT_FETCH_FAILED', message: error?.message })}\n`
    )
    process.exitCode = 1
  })
}
