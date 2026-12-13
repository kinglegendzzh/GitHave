#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  PAPERCLIP_COMMIT,
  PAPERCLIP_REMOTE,
  PAPERCLIP_TREE,
  PINNED_NODE_RANGE,
  PINNED_PNPM_VERSION,
  canonicalSourceLockDigest,
  createPristineEvidence,
  loadSourceLock,
  validateSourceLock
} from './verify-source-lock.mjs'

const SHA_PATTERN = /^[a-f0-9]{40}$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const MAX_GIT_OUTPUT_BYTES = 512 * 1024 * 1024
const MAX_ARCHIVE_ENTRY_BYTES = 512 * 1024 * 1024
const MAX_ARCHIVE_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
const STORE_RECEIPT = '.githave-pnpm-store-receipt.json'
const PRISTINE_ROOT_PATH = 'vendor/paperclip/upstream'
const EPOCH_ONE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-1.json'
const EPOCH_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-2.json'
const EPOCH_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-3.json'
const EPOCH_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-4.json'
const EPOCH_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-5.json'
const EPOCH_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-6.json'
const EPOCH_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-7.json'
const EPOCH_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-8.json'
const EPOCH_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-9.json'
const EPOCH_TEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-10.json'
const EPOCH_ELEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-11.json'
const EPOCH_TWELVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-12.json'
const EPOCH_THIRTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-13.json'
const EPOCH_FOURTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-14.json'
const EPOCH_FIFTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-15.json'
const EPOCH_SIXTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-16.json'
const EPOCH_SEVENTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-17.json'
const EPOCH_EIGHTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-18.json'
const EPOCH_NINETEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-19.json'
const EPOCH_TWENTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-20.json'
const EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-21.json'
const EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-22.json'
const EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-23.json'
const EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-24.json'
const EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-25.json'
const EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-26.json'
const EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-27.json'
const EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-28.json'
const EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const SUCCESSOR_SOURCE_LOCK_PATHS = Object.freeze([
  EPOCH_TWO_SOURCE_LOCK_PATH,
  EPOCH_THREE_SOURCE_LOCK_PATH,
  EPOCH_FOUR_SOURCE_LOCK_PATH,
  EPOCH_FIVE_SOURCE_LOCK_PATH,
  EPOCH_SIX_SOURCE_LOCK_PATH,
  EPOCH_SEVEN_SOURCE_LOCK_PATH,
  EPOCH_EIGHT_SOURCE_LOCK_PATH,
  EPOCH_NINE_SOURCE_LOCK_PATH,
  EPOCH_TEN_SOURCE_LOCK_PATH,
  EPOCH_ELEVEN_SOURCE_LOCK_PATH,
  EPOCH_TWELVE_SOURCE_LOCK_PATH,
  EPOCH_THIRTEEN_SOURCE_LOCK_PATH,
  EPOCH_FOURTEEN_SOURCE_LOCK_PATH,
  EPOCH_FIFTEEN_SOURCE_LOCK_PATH,
  EPOCH_SIXTEEN_SOURCE_LOCK_PATH,
  EPOCH_SEVENTEEN_SOURCE_LOCK_PATH,
  EPOCH_EIGHTEEN_SOURCE_LOCK_PATH,
  EPOCH_NINETEEN_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH,
  EPOCH_THIRTY_SOURCE_LOCK_PATH
])
const EPOCH_ONE_RAW_SHA256 = '78bacaf54d9ef5e084c93de5bf54ec59902ebb5778d2bd12cf2905689a294ce6'
const EPOCH_TWO_RAW_SHA256 = '0772284fb9e87f77a038e8db41bf1c8aba58f4d77a75384bab29dd9ad0b49695'
const EPOCH_THREE_RAW_SHA256 = '49f89aaab6fc2cd26b9dcee7bb65043a34e2c8ef54efeb587674058606b71f9f'
const EPOCH_FOUR_RAW_SHA256 = '56cb7b8ff520716ffa403dbac1edce2d4dacbd3a37cce33967d2ae39a59b32b2'
const EPOCH_FIVE_RAW_SHA256 = 'e1ac09026a585a1c27acd9a98eca84983c2d9dec26c6c3fc8849a25cfc6e06f2'
const EPOCH_SIX_RAW_SHA256 = '574be0c70cef4627039347b6e9107437c52974d91ea6d6899f7540078cfbda1d'
const EPOCH_SEVEN_RAW_SHA256 = '2399de6c55e440436aaf1b0893565df866ccbaf462a2af23a11c3a235c61eec7'
const EPOCH_EIGHT_RAW_SHA256 = '40d7075efbae14d466323776c14895f563680b489818b1ff4d89ed9e897bd843'
const EPOCH_NINE_RAW_SHA256 = '77472556fdd6c6f5afa491739caf5121b149fd7e72e92d9dc4e1b6806ab8a1b7'
const EPOCH_TEN_RAW_SHA256 = '0119050224ee6bad741ab50597cd70b9f48ffe3b9a8c33f9422ec23ae6b5a6cf'
const EPOCH_ELEVEN_RAW_SHA256 = '319c2602ffa6a3db6a727a001233a1d6f35bba67fbc3dbac94f942ef66c90a83'
const EPOCH_TWELVE_RAW_SHA256 = '2a75d4b03edb29b10d0292cad9fba432892d3b09926ace21e9beb072af250388'
const EPOCH_THIRTEEN_RAW_SHA256 = '45428030de061a82bc50488e808af13dd91501856d9bdb84bc4c6d6cccdb1380'
const EPOCH_FOURTEEN_RAW_SHA256 = '5c1e0465f2f12b778827885b95f297231aa0c9668dcf50ad3a924a17fbf8811f'
const EPOCH_FIFTEEN_RAW_SHA256 = 'dd9c5aa7e801ed8fd177c2070bf98d18ededebbe729e19c9e0011ecea17c7c20'
const EPOCH_SIXTEEN_RAW_SHA256 = '77349ce8c47fa10349de8ea72c9a9b71dd65bd2e0c44fb170a0cefb84cef4730'
const EPOCH_SEVENTEEN_RAW_SHA256 = 'd696035437325dfb3309a98be25ca9850124fe2e2869f91b55aa615661e4a7e3'
const EPOCH_EIGHTEEN_RAW_SHA256 = '0103e0c49ff298943a957992ebdd30599bde9af338cf72a4bba19a8219ac41fa'
const EPOCH_NINETEEN_RAW_SHA256 = 'f764de4247207e4880f98fb91db371152b6e118bae188ce70ca2e80ac3bdc152'
const EPOCH_TWENTY_RAW_SHA256 = '4d4f776a3356fcb989069c4c0eaab2f81d30301a154f70fea7ee11ed0b55dcc1'
const EPOCH_TWENTY_ONE_RAW_SHA256 = '2cd72fc0569de93cc37505a8f1df622fba96a5216daea11388f2ae5558effc3e'
const EPOCH_TWENTY_TWO_RAW_SHA256 = '8d31ba9bd25b61db746fc39ddfe54d46001a353b213636946c0e403181c99ca0'
const EPOCH_TWENTY_THREE_RAW_SHA256 = '2665c4de5dff446cb1977351657fc988a3c0fe7a126d9eb20f2bb8f4dbe01e71'
const EPOCH_TWENTY_FOUR_RAW_SHA256 = '1eee82b7d7cc02bfb6460c152afce3cdec805425dc5f13b6f3bb30328c3a1ce9'
const EPOCH_TWENTY_FIVE_RAW_SHA256 = '198488816ddd4a8d26a0b40ece4cd37d599ec516a9e71e4648dec6e2533e7f26'
const EPOCH_TWENTY_SIX_RAW_SHA256 = '11ccb8b85e5ee19b2bf282dd657e7a95f931ecf19e5ca93b2f5640523265a42b'
const EPOCH_TWENTY_SEVEN_RAW_SHA256 = '4e5df8192dc0ac648b42af6a2906b54b245986e4245b35edee9b2cde1e3f401a'
const EPOCH_TWENTY_EIGHT_RAW_SHA256 = '6b611ba7e4f97bb1d3eb9709ca32012e78d9b3efce031b1956c0d09e3c4515f6'
const EPOCH_TWENTY_NINE_RAW_SHA256 = '77ff2d04fb1f8098b51d2303938c3673afc4e8eaf5e5c1a82d5eca4afa8f56a8'

class UpstreamAcquisitionError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'UpstreamAcquisitionError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new UpstreamAcquisitionError(code, message, report)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function buildOfflineReplayCopyOptions() {
  return {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactObject(value, keys) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...keys].sort(compareCodePoints)
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

function isInside(parent, candidate) {
  const root = path.resolve(parent)
  const target = path.resolve(candidate)
  return target === root || target.startsWith(`${root}${path.sep}`)
}

export function assertSafeProductionPath(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.includes('\0')) {
    fail('FORBIDDEN_BUILD_INPUT_PATH', 'Build input path is invalid')
  }
  const resolved = path.resolve(candidate)
  if (
    resolved === '/tmp' ||
    resolved.startsWith('/tmp/') ||
    resolved === '/private/tmp' ||
    resolved.startsWith('/private/tmp/')
  ) {
    fail('FORBIDDEN_BUILD_INPUT_PATH', 'Development /tmp clones are forbidden build inputs')
  }
  return resolved
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Acquisition arguments must be strings')
  }
  const successorCombinations = new Map([
    [
      '--promote-predecessor-store-chain=30\0--offline',
      {
        action: 'promote-predecessor-store-chain',
        mode: 'offline',
        sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH
      }
    ],
    [
      '--promote-predecessor-store-chain=29\0--offline',
      {
        action: 'promote-predecessor-store-chain',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      }
    ],
    [
      '--promote-predecessor-store-chain=28\0--offline',
      {
        action: 'promote-predecessor-store-chain',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      }
    ],
    [
      '--promote-predecessor-store-chain=27\0--offline',
      {
        action: 'promote-predecessor-store-chain',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THREE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THREE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FOUR_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FOUR_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FIVE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FIVE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SIX_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SIX_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SEVEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SEVEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_EIGHT_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_EIGHT_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_NINE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_NINE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_ELEVEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_ELEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_ELEVEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_ELEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWELVE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWELVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWELVE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWELVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THIRTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THIRTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FOURTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FOURTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FIFTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_FIFTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SIXTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SIXTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SEVENTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SEVENTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_SEVENTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_SEVENTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_EIGHTEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_EIGHTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_EIGHTEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_EIGHTEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_NINETEEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_NINETEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_NINETEEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_NINETEEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THIRTY_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_THIRTY_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH}\0--promote-predecessor-store\0--offline`,
      {
        action: 'promote-predecessor-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      }
    ],
    [
      `--source-lock=${EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH}\0--verify-pnpm-store\0--offline`,
      {
        action: 'verify-pnpm-store',
        mode: 'offline',
        sourceLockPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      }
    ]
  ])
  const successorSelection = successorCombinations.get(argv.join('\0'))
  if (successorSelection !== undefined) return successorSelection
  if (argv.length === 1 && argv[0] === '--mode=offline') {
    return {
      action: 'verify-active',
      mode: 'offline',
      sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
    }
  }
  if (argv.length !== 2) {
    fail('INVALID_ARGUMENTS', 'Acquisition requires one mode and one action')
  }
  const combinations = new Map([
    ['--mode=online\0--import-only', { action: 'import-only', mode: 'online' }],
    ['--mode=offline\0--verify-only', { action: 'verify-only', mode: 'offline' }],
    ['--mode=online\0--prepare-pnpm-store', { action: 'prepare-pnpm-store', mode: 'online' }],
    ['--mode=offline\0--verify-pnpm-store', { action: 'verify-pnpm-store', mode: 'offline' }]
  ])
  const selected = combinations.get(argv.join('\0'))
  if (selected === undefined) {
    fail('INVALID_ARGUMENTS', 'Acquisition mode/action combination is closed and order-sensitive')
  }
  return selected
}

function invocation(args, output = 'text') {
  return {
    args,
    command: 'git',
    options: { shell: false },
    output
  }
}

export function buildFetchPlan({ bareCachePath, source } = {}) {
  if (
    typeof bareCachePath !== 'string' ||
    bareCachePath.length === 0 ||
    !isPlainObject(source) ||
    typeof source.remote !== 'string' ||
    source.remote.length === 0 ||
    !SHA_PATTERN.test(source.commit) ||
    !SHA_PATTERN.test(source.tree)
  ) {
    fail('INVALID_SOURCE_IDENTITY', 'Fetch plan requires an immutable source identity')
  }
  const gitDirectoryArgument = `--git-dir=${path.resolve(bareCachePath)}`
  return [
    invocation(['init', '--bare', path.resolve(bareCachePath)]),
    invocation([gitDirectoryArgument, 'fetch', '--no-tags', source.remote, source.commit]),
    invocation([gitDirectoryArgument, 'cat-file', '-e', `${source.commit}^{commit}`]),
    invocation([gitDirectoryArgument, 'show', '-s', '--format=%T', source.commit]),
    invocation([gitDirectoryArgument, 'archive', '--format=tar', source.commit], 'buffer')
  ]
}

function defaultGitDriver(request) {
  const result = spawnSync(request.command, request.args, {
    ...request.options,
    encoding: request.output === 'buffer' ? null : 'utf8',
    maxBuffer: MAX_GIT_OUTPUT_BYTES
  })
  return {
    error: result.error,
    exitCode: result.status,
    stderr:
      request.output === 'buffer'
        ? Buffer.from(result.stderr ?? []).toString('utf8')
        : (result.stderr ?? ''),
    stdout: result.stdout
  }
}

function executeGit(request, gitDriver, code) {
  const result = gitDriver(request)
  if (result?.error !== undefined || result?.exitCode !== 0) {
    fail(code, `Git ${request.args[1] ?? request.args[0]} failed`)
  }
  return result.stdout
}

function parseTarOctal(buffer, start, length, label) {
  const raw = buffer
    .subarray(start, start + length)
    .toString('ascii')
    .replace(/\0.*$/s, '')
    .trim()
  if (raw === '') return 0
  if (!/^[0-7]+$/.test(raw)) fail('INVALID_SOURCE_ARCHIVE', `${label} is invalid`)
  const value = Number.parseInt(raw, 8)
  if (!Number.isSafeInteger(value)) fail('INVALID_SOURCE_ARCHIVE', `${label} is too large`)
  return value
}

function readTarString(buffer, start, length) {
  const field = buffer.subarray(start, start + length)
  const terminator = field.indexOf(0)
  return field.subarray(0, terminator < 0 ? field.length : terminator).toString('utf8')
}

function verifyTarChecksum(header) {
  const expected = parseTarOctal(header, 148, 8, 'tar checksum')
  let actual = 0
  for (let index = 0; index < header.length; index += 1) {
    actual += index >= 148 && index < 156 ? 32 : header[index]
  }
  if (actual !== expected) fail('INVALID_SOURCE_ARCHIVE', 'Tar header checksum mismatch')
}

function parsePax(payload) {
  const values = {}
  let offset = 0
  while (offset < payload.length) {
    const space = payload.indexOf(32, offset)
    if (space < 0) fail('INVALID_SOURCE_ARCHIVE', 'PAX record has no length delimiter')
    const lengthText = payload.subarray(offset, space).toString('ascii')
    if (!/^[1-9][0-9]*$/.test(lengthText)) {
      fail('INVALID_SOURCE_ARCHIVE', 'PAX record length is invalid')
    }
    const length = Number.parseInt(lengthText, 10)
    const end = offset + length
    if (!Number.isSafeInteger(length) || end > payload.length || payload[end - 1] !== 10) {
      fail('INVALID_SOURCE_ARCHIVE', 'PAX record is truncated')
    }
    const record = payload.subarray(space + 1, end - 1).toString('utf8')
    const separator = record.indexOf('=')
    if (separator <= 0) fail('INVALID_SOURCE_ARCHIVE', 'PAX record is malformed')
    values[record.slice(0, separator)] = record.slice(separator + 1)
    offset = end
  }
  return values
}

function safeArchivePath(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    fail('INVALID_SOURCE_ARCHIVE', 'Archive path is not repository-relative')
  }
  const withoutDirectorySuffix = value.endsWith('/') ? value.slice(0, -1) : value
  const normalized = path.posix.normalize(withoutDirectorySuffix)
  if (
    normalized === '' ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized !== withoutDirectorySuffix
  ) {
    fail('INVALID_SOURCE_ARCHIVE', 'Archive path escaped the snapshot')
  }
  return normalized
}

function resolveArchiveTarget(root, archivePath) {
  const target = path.resolve(root, ...archivePath.split('/'))
  if (!isInside(root, target) || target === path.resolve(root)) {
    fail('INVALID_SOURCE_ARCHIVE', 'Archive entry escaped the snapshot')
  }
  return target
}

function safeSymlinkTarget(outputRoot, linkPath, target) {
  if (
    typeof target !== 'string' ||
    target.length === 0 ||
    target.includes('\0') ||
    target.includes('\\') ||
    path.isAbsolute(target)
  ) {
    fail('INVALID_SOURCE_ARCHIVE', 'Archive symlink target is invalid')
  }
  const resolved = path.resolve(path.dirname(linkPath), target)
  if (!isInside(outputRoot, resolved)) {
    fail('INVALID_SOURCE_ARCHIVE', 'Archive symlink escaped the snapshot')
  }
  return target
}

function extractTarArchive(archive, outputRoot) {
  if (!Buffer.isBuffer(archive) || archive.length === 0) {
    fail('INVALID_SOURCE_ARCHIVE', 'Git archive did not return bytes')
  }
  let offset = 0
  let extractedBytes = 0
  let pendingPax = {}
  let pendingLongPath = null
  const seen = new Set()
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512)
    offset += 512
    if (header.every((byte) => byte === 0)) break
    verifyTarChecksum(header)
    const size = parseTarOctal(header, 124, 12, 'tar entry size')
    const mode = parseTarOctal(header, 100, 8, 'tar entry mode')
    if (size > MAX_ARCHIVE_ENTRY_BYTES) {
      fail('INVALID_SOURCE_ARCHIVE', 'Archive entry exceeded the size limit')
    }
    const paddedSize = Math.ceil(size / 512) * 512
    if (offset + paddedSize > archive.length) {
      fail('INVALID_SOURCE_ARCHIVE', 'Archive entry payload is truncated')
    }
    const payload = archive.subarray(offset, offset + size)
    offset += paddedSize
    const type = String.fromCharCode(header[156] || 48)
    const prefix = readTarString(header, 345, 155)
    const name = readTarString(header, 0, 100)
    const headerPath = prefix === '' ? name : `${prefix}/${name}`

    if (type === 'g') continue
    if (type === 'x') {
      pendingPax = parsePax(payload)
      continue
    }
    if (type === 'L') {
      pendingLongPath = payload.toString('utf8').replace(/\0.*$/s, '')
      continue
    }

    const archivePath = safeArchivePath(pendingPax.path ?? pendingLongPath ?? headerPath)
    const linkTarget = pendingPax.linkpath ?? readTarString(header, 157, 100)
    pendingPax = {}
    pendingLongPath = null
    if (seen.has(archivePath)) {
      fail('INVALID_SOURCE_ARCHIVE', `Duplicate archive entry: ${archivePath}`)
    }
    seen.add(archivePath)
    const target = resolveArchiveTarget(outputRoot, archivePath)
    if (type === '5') {
      fs.mkdirSync(target, { recursive: true, mode: mode & 0o777 })
      continue
    }
    if (type === '2') {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.symlinkSync(safeSymlinkTarget(outputRoot, target, linkTarget), target)
      continue
    }
    if (type !== '0') {
      fail('INVALID_SOURCE_ARCHIVE', `Unsupported archive entry type: ${type}`)
    }
    extractedBytes += size
    if (extractedBytes > MAX_ARCHIVE_TOTAL_BYTES) {
      fail('INVALID_SOURCE_ARCHIVE', 'Archive exceeded the total extraction limit')
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const descriptor = fs.openSync(target, 'wx', mode & 0o777)
    try {
      fs.writeFileSync(descriptor, payload)
      fs.fsyncSync(descriptor)
    } finally {
      fs.closeSync(descriptor)
    }
  }
  if (seen.size === 0) fail('INVALID_SOURCE_ARCHIVE', 'Git archive was empty')
}

function validateIdentityPolicy(source, identityPolicy) {
  if (
    !exactObject(source, ['commit', 'remote', 'tree']) ||
    !exactObject(identityPolicy, ['commit', 'remote', 'tree']) ||
    !SHA_PATTERN.test(source.commit) ||
    !SHA_PATTERN.test(source.tree) ||
    canonicalJson(source) !== canonicalJson(identityPolicy)
  ) {
    fail('INVALID_SOURCE_IDENTITY', 'Source lock does not match the immutable identity policy')
  }
}

function validateAcquisitionLock(sourceLock, identityPolicy) {
  if (
    !isPlainObject(sourceLock) ||
    sourceLock.schemaVersion !== 1 ||
    !['acquiring', 'patching', 'complete'].includes(sourceLock.state) ||
    !exactObject(sourceLock.toolchain, ['node', 'pnpm']) ||
    sourceLock.toolchain.node !== PINNED_NODE_RANGE ||
    sourceLock.toolchain.pnpm !== PINNED_PNPM_VERSION
  ) {
    fail('INVALID_SOURCE_LOCK', 'Source lock acquisition identity is incomplete')
  }
  validateIdentityPolicy(sourceLock.source, identityPolicy)
  if (sourceLock.state === 'acquiring') {
    if (!exactObject(sourceLock, ['schemaVersion', 'source', 'state', 'toolchain'])) {
      fail('INVALID_SOURCE_LOCK', 'Acquiring source lock contains undeclared fields')
    }
    return
  }
  if (!isPlainObject(sourceLock.pristine) || !isPlainObject(sourceLock.license)) {
    fail('INVALID_SOURCE_LOCK', 'Advanced source lock lacks pristine acquisition evidence')
  }
}

function licenseRecord(snapshotRoot) {
  const licensePath = path.join(snapshotRoot, 'LICENSE')
  let bytes
  try {
    bytes = fs.readFileSync(licensePath)
  } catch {
    fail('SOURCE_LICENSE_MISMATCH', 'Paperclip LICENSE is missing from the archive')
  }
  const text = bytes.toString('utf8')
  if (!text.startsWith('MIT License') || !text.includes('Permission is hereby granted')) {
    fail('SOURCE_LICENSE_MISMATCH', 'Paperclip archive does not contain the MIT license')
  }
  return {
    path: `${PRISTINE_ROOT_PATH}/LICENSE`,
    sha256: sha256Bytes(bytes),
    spdx: 'MIT'
  }
}

function proposedPatchingLock(sourceLock, pristine, license) {
  return {
    schemaVersion: 1,
    state: 'patching',
    source: { ...sourceLock.source },
    toolchain: { ...sourceLock.toolchain },
    pristine,
    license,
    patches: []
  }
}

function sourceCachePath(cacheRoot, sourceLockDigest) {
  if (!SHA256_PATTERN.test(sourceLockDigest)) {
    fail('INVALID_SOURCE_LOCK', 'Source lock digest is invalid')
  }
  return path.join(path.resolve(cacheRoot), 'source', sourceLockDigest, 'paperclip.git')
}

function readSnapshotFromBare({ bareCachePath, gitDriver, outputRoot, source }) {
  const plan = buildFetchPlan({ bareCachePath, source }).slice(2)
  executeGit(plan[0], gitDriver, 'SOURCE_COMMIT_MISSING')
  const actualTree = String(executeGit(plan[1], gitDriver, 'SOURCE_TREE_MISMATCH')).trim()
  if (actualTree !== source.tree) {
    fail('SOURCE_TREE_MISMATCH', 'Fetched Paperclip commit tree does not match the lock')
  }
  const archive = executeGit(plan[2], gitDriver, 'SOURCE_ARCHIVE_FAILED')
  extractTarArchive(archive, outputRoot)
  const pristine = createPristineEvidence(outputRoot, { rootPath: PRISTINE_ROOT_PATH })
  return { license: licenseRecord(outputRoot), pristine }
}

function verifyLockedPristine(sourceLock, actual) {
  if (
    canonicalJson(sourceLock.pristine) !== canonicalJson(actual.pristine) ||
    canonicalJson(sourceLock.license) !== canonicalJson(actual.license)
  ) {
    fail('SOURCE_CACHE_DIGEST_MISMATCH', 'Cached source archive differs from the source lock')
  }
}

function verifyImportedPristine(repositoryRoot, sourceLock) {
  const importedRoot = path.join(repositoryRoot, ...PRISTINE_ROOT_PATH.split('/'))
  let actual
  try {
    actual = createPristineEvidence(importedRoot, { rootPath: PRISTINE_ROOT_PATH })
  } catch {
    fail('IMPORTED_PRISTINE_MISMATCH', 'Imported pristine tree is unavailable')
  }
  if (canonicalJson(actual) !== canonicalJson(sourceLock.pristine)) {
    fail('IMPORTED_PRISTINE_MISMATCH', 'Imported pristine tree drifted from the source lock')
  }
}

function installImportedSnapshot(snapshotRoot, repositoryRoot) {
  const destination = path.join(repositoryRoot, ...PRISTINE_ROOT_PATH.split('/'))
  if (fs.existsSync(destination)) {
    const sourceEvidence = createPristineEvidence(snapshotRoot, {
      rootPath: PRISTINE_ROOT_PATH
    })
    const destinationEvidence = createPristineEvidence(destination, {
      rootPath: PRISTINE_ROOT_PATH
    })
    if (canonicalJson(sourceEvidence) !== canonicalJson(destinationEvidence)) {
      fail('IMPORT_DESTINATION_EXISTS', 'Existing pristine import differs from the locked archive')
    }
    return
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.cpSync(snapshotRoot, destination, {
    errorOnExist: true,
    force: false,
    preserveTimestamps: false,
    recursive: true,
    verbatimSymlinks: true
  })
}

function makeTemporaryDirectory(parent, prefix) {
  fs.mkdirSync(parent, { recursive: true })
  return fs.mkdtempSync(path.join(parent, prefix))
}

function productionIdentity() {
  return {
    commit: PAPERCLIP_COMMIT,
    remote: PAPERCLIP_REMOTE,
    tree: PAPERCLIP_TREE
  }
}

export function acquireSourceSnapshot({
  action,
  cacheRoot,
  gitDriver = defaultGitDriver,
  identityPolicy = productionIdentity(),
  mode,
  repositoryRoot,
  sourceLock
} = {}) {
  if (
    !['online', 'offline'].includes(mode) ||
    !['import-only', 'verify-only'].includes(action) ||
    (mode === 'online' && action !== 'import-only') ||
    (mode === 'offline' && action !== 'verify-only') ||
    typeof cacheRoot !== 'string' ||
    typeof repositoryRoot !== 'string' ||
    typeof gitDriver !== 'function'
  ) {
    fail('INVALID_ARGUMENTS', 'Source acquisition invocation is invalid')
  }
  validateAcquisitionLock(sourceLock, identityPolicy)
  const cache = assertSafeProductionPath(cacheRoot)
  const repository = assertSafeProductionPath(repositoryRoot)
  const snapshotParent = path.join(cache, 'snapshots')
  const snapshotRoot = makeTemporaryDirectory(snapshotParent, '.snapshot-')
  let stagingRoot = null
  try {
    let bareCachePath
    let cacheKey
    let actual
    let proposal
    if (mode === 'online') {
      stagingRoot = makeTemporaryDirectory(path.join(cache, 'source'), '.staging-')
      const stagingBare = path.join(stagingRoot, 'paperclip.git')
      const plan = buildFetchPlan({ bareCachePath: stagingBare, source: sourceLock.source })
      executeGit(plan[0], gitDriver, 'SOURCE_CACHE_INITIALIZATION_FAILED')
      executeGit(plan[1], gitDriver, 'SOURCE_FETCH_FAILED')
      actual = readSnapshotFromBare({
        bareCachePath: stagingBare,
        gitDriver,
        outputRoot: snapshotRoot,
        source: sourceLock.source
      })
      proposal = proposedPatchingLock(sourceLock, actual.pristine, actual.license)
      cacheKey = canonicalSourceLockDigest(proposal)
      bareCachePath = sourceCachePath(cache, cacheKey)
      if (fs.existsSync(bareCachePath)) {
        const validationRoot = makeTemporaryDirectory(snapshotParent, '.cache-validation-')
        try {
          const cached = readSnapshotFromBare({
            bareCachePath,
            gitDriver,
            outputRoot: validationRoot,
            source: sourceLock.source
          })
          if (canonicalJson(cached) !== canonicalJson(actual)) {
            fail('SOURCE_CACHE_COLLISION', 'Existing source-lock keyed cache bytes differ')
          }
        } finally {
          fs.rmSync(validationRoot, { force: true, recursive: true })
        }
      } else {
        fs.mkdirSync(path.dirname(bareCachePath), { recursive: true })
        fs.renameSync(stagingBare, bareCachePath)
      }
      installImportedSnapshot(snapshotRoot, repository)
      verifyImportedPristine(repository, proposal)
    } else {
      cacheKey = canonicalSourceLockDigest(sourceLock)
      bareCachePath = sourceCachePath(cache, cacheKey)
      if (!fs.existsSync(path.join(bareCachePath, 'HEAD'))) {
        fail('SOURCE_CACHE_MISS', 'Offline source-lock keyed bare cache is missing')
      }
      actual = readSnapshotFromBare({
        bareCachePath,
        gitDriver,
        outputRoot: snapshotRoot,
        source: sourceLock.source
      })
      verifyLockedPristine(sourceLock, actual)
      verifyImportedPristine(repository, sourceLock)
      proposal = sourceLock
    }
    return {
      schemaVersion: 1,
      status: 'pass',
      action,
      cacheKey,
      license: actual.license,
      mode,
      pristine: actual.pristine,
      proposedPatchingLock: proposal,
      source: { ...sourceLock.source }
    }
  } finally {
    fs.rmSync(snapshotRoot, { force: true, recursive: true })
    if (stagingRoot !== null) fs.rmSync(stagingRoot, { force: true, recursive: true })
  }
}

function digestDirectory(root, excludedBasename = null, rootPrefix = '') {
  const records = []

  function visit(directory, prefix = '') {
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => compareCodePoints(left.name, right.name))
    for (const entry of entries) {
      if (prefix === '' && entry.name === excludedBasename) continue
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolute, relative)
        continue
      }
      if (!entry.isFile()) fail('PNPM_STORE_INVALID', 'pnpm store contains a non-file entry')
      const bytes = fs.readFileSync(absolute)
      records.push({ path: relative, sha256: sha256Bytes(bytes), size: bytes.length })
    }
  }

  visit(root, rootPrefix)
  return {
    digest: sha256Bytes(canonicalJson(records)),
    files: records.length
  }
}

export function createStoreContentVerificationCache(
  digestDriver = ({ excludedBasename, root, rootPrefix }) =>
    digestDirectory(root, excludedBasename, rootPrefix)
) {
  if (typeof digestDriver !== 'function') {
    fail('INVALID_ARGUMENTS', 'Store content digest driver must be a function')
  }
  const verified = new Map()
  return {
    verify({ excludedBasename = null, identityKey, root, rootPrefix = '' } = {}) {
      if (
        typeof identityKey !== 'string' ||
        identityKey.length === 0 ||
        typeof root !== 'string' ||
        root.length === 0 ||
        (excludedBasename !== null && typeof excludedBasename !== 'string') ||
        typeof rootPrefix !== 'string'
      ) {
        fail('INVALID_ARGUMENTS', 'Store content digest request is incomplete')
      }
      if (verified.has(identityKey)) return verified.get(identityKey)
      const result = digestDriver({ excludedBasename, root, rootPrefix })
      if (
        !isPlainObject(result) ||
        !SHA256_PATTERN.test(result.digest) ||
        !Number.isSafeInteger(result.files) ||
        result.files <= 0
      ) {
        fail('PNPM_STORE_INVALID', 'Store content digest result is invalid')
      }
      const snapshot = { digest: result.digest, files: result.files }
      verified.set(identityKey, snapshot)
      return snapshot
    }
  }
}

function requireRegularDirectory(directory, code, message) {
  let stats
  try {
    stats = fs.lstatSync(directory)
  } catch {
    fail(code, message)
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) fail(code, message)
  return stats
}

function pathExistsLexically(candidate) {
  try {
    fs.lstatSync(candidate)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

function readRegularJsonFile(file, code, message) {
  let stats
  let bytes
  let value
  try {
    stats = fs.lstatSync(file)
    bytes = fs.readFileSync(file)
    value = JSON.parse(bytes.toString('utf8'))
  } catch {
    fail(code, message)
  }
  if (!stats.isFile() || stats.isSymbolicLink()) fail(code, message)
  return { bytes, value }
}

function storePathForDigest(cacheRoot, sourceLockDigest) {
  return path.join(cacheRoot, 'pnpm-store', sourceLockDigest, 'store')
}

function requireClosedStoreKey(storeKeyPath, code, message) {
  requireRegularDirectory(storeKeyPath, code, message)
  let entries
  try {
    entries = fs.readdirSync(storeKeyPath, { withFileTypes: true })
  } catch {
    fail(code, message)
  }
  if (
    entries.length !== 1 ||
    entries[0].name !== 'store' ||
    !entries[0].isDirectory() ||
    entries[0].isSymbolicLink()
  ) {
    fail(code, message)
  }
}

function validateStoreLockAuthority(repositoryRoot, sourceLockPath) {
  const epoch =
    sourceLockPath === EPOCH_THIRTY_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 30,
          predecessorLockEpoch: 29,
          predecessorPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_NINE_RAW_SHA256,
          predecessorSchemaVersion: 29,
          schemaVersion: 30
        }
      : sourceLockPath === EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 29,
          predecessorLockEpoch: 28,
          predecessorPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_EIGHT_RAW_SHA256,
          predecessorSchemaVersion: 28,
          schemaVersion: 29
        }
      : sourceLockPath === EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 28,
          predecessorLockEpoch: 27,
          predecessorPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_SEVEN_RAW_SHA256,
          predecessorSchemaVersion: 27,
          schemaVersion: 28
        }
      : sourceLockPath === EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 27,
          predecessorLockEpoch: 26,
          predecessorPath: EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_SIX_RAW_SHA256,
          predecessorSchemaVersion: 26,
          schemaVersion: 27
        }
      : sourceLockPath === EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 26,
          predecessorLockEpoch: 25,
          predecessorPath: EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_FIVE_RAW_SHA256,
          predecessorSchemaVersion: 25,
          schemaVersion: 26
        }
      : sourceLockPath === EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 25,
          predecessorLockEpoch: 24,
          predecessorPath: EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_FOUR_RAW_SHA256,
          predecessorSchemaVersion: 24,
          schemaVersion: 25
        }
      : sourceLockPath === EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 24,
          predecessorLockEpoch: 23,
          predecessorPath: EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_THREE_RAW_SHA256,
          predecessorSchemaVersion: 23,
          schemaVersion: 24
        }
      : sourceLockPath === EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 23,
          predecessorLockEpoch: 22,
          predecessorPath: EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_TWO_RAW_SHA256,
          predecessorSchemaVersion: 22,
          schemaVersion: 23
        }
      : sourceLockPath === EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 22,
          predecessorLockEpoch: 21,
          predecessorPath: EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_ONE_RAW_SHA256,
          predecessorSchemaVersion: 21,
          schemaVersion: 22
        }
      : sourceLockPath === EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 21,
          predecessorLockEpoch: 20,
          predecessorPath: EPOCH_TWENTY_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWENTY_RAW_SHA256,
          predecessorSchemaVersion: 20,
          schemaVersion: 21
        }
      : sourceLockPath === EPOCH_TWENTY_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 20,
          predecessorLockEpoch: 19,
          predecessorPath: EPOCH_NINETEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_NINETEEN_RAW_SHA256,
          predecessorSchemaVersion: 19,
          schemaVersion: 20
        }
      : sourceLockPath === EPOCH_NINETEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 19,
          predecessorLockEpoch: 18,
          predecessorPath: EPOCH_EIGHTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_EIGHTEEN_RAW_SHA256,
          predecessorSchemaVersion: 18,
          schemaVersion: 19
        }
      : sourceLockPath === EPOCH_EIGHTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 18,
          predecessorLockEpoch: 17,
          predecessorPath: EPOCH_SEVENTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_SEVENTEEN_RAW_SHA256,
          predecessorSchemaVersion: 17,
          schemaVersion: 18
        }
      : sourceLockPath === EPOCH_SEVENTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 17,
          predecessorLockEpoch: 16,
          predecessorPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_SIXTEEN_RAW_SHA256,
          predecessorSchemaVersion: 16,
          schemaVersion: 17
        }
      : sourceLockPath === EPOCH_SIXTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 16,
          predecessorLockEpoch: 15,
          predecessorPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_FIFTEEN_RAW_SHA256,
          predecessorSchemaVersion: 15,
          schemaVersion: 16
        }
      : sourceLockPath === EPOCH_FIFTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 15,
          predecessorLockEpoch: 14,
          predecessorPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_FOURTEEN_RAW_SHA256,
          predecessorSchemaVersion: 14,
          schemaVersion: 15
        }
      : sourceLockPath === EPOCH_FOURTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 14,
          predecessorLockEpoch: 13,
          predecessorPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_THIRTEEN_RAW_SHA256,
          predecessorSchemaVersion: 13,
          schemaVersion: 14
        }
      : sourceLockPath === EPOCH_THIRTEEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 13,
          predecessorLockEpoch: 12,
          predecessorPath: EPOCH_TWELVE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TWELVE_RAW_SHA256,
          predecessorSchemaVersion: 12,
          schemaVersion: 13
        }
      : sourceLockPath === EPOCH_TWELVE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 12,
          predecessorLockEpoch: 11,
          predecessorPath: EPOCH_ELEVEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_ELEVEN_RAW_SHA256,
          predecessorSchemaVersion: 11,
          schemaVersion: 12
        }
      : sourceLockPath === EPOCH_ELEVEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 11,
          predecessorLockEpoch: 10,
          predecessorPath: EPOCH_TEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_TEN_RAW_SHA256,
          predecessorSchemaVersion: 10,
          schemaVersion: 11
        }
      : sourceLockPath === EPOCH_TEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 10,
          predecessorLockEpoch: 9,
          predecessorPath: EPOCH_NINE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_NINE_RAW_SHA256,
          predecessorSchemaVersion: 9,
          schemaVersion: 10
        }
      : sourceLockPath === EPOCH_NINE_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 9,
          predecessorLockEpoch: 8,
          predecessorPath: EPOCH_EIGHT_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_EIGHT_RAW_SHA256,
          predecessorSchemaVersion: 8,
          schemaVersion: 9
        }
      : sourceLockPath === EPOCH_EIGHT_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 8,
          predecessorLockEpoch: 7,
          predecessorPath: EPOCH_SEVEN_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_SEVEN_RAW_SHA256,
          predecessorSchemaVersion: 7,
          schemaVersion: 8
        }
      : sourceLockPath === EPOCH_SEVEN_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 7,
          predecessorLockEpoch: 6,
          predecessorPath: EPOCH_SIX_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_SIX_RAW_SHA256,
          predecessorSchemaVersion: 6,
          schemaVersion: 7
        }
      : sourceLockPath === EPOCH_SIX_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 6,
          predecessorLockEpoch: 5,
          predecessorPath: EPOCH_FIVE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_FIVE_RAW_SHA256,
          predecessorSchemaVersion: 5,
          schemaVersion: 6
        }
      : sourceLockPath === EPOCH_TWO_SOURCE_LOCK_PATH
      ? {
          lockEpoch: 2,
          predecessorLockEpoch: undefined,
          predecessorPath: EPOCH_ONE_SOURCE_LOCK_PATH,
          predecessorRawSha256: EPOCH_ONE_RAW_SHA256,
          predecessorSchemaVersion: 1,
          schemaVersion: 2
        }
      : sourceLockPath === EPOCH_THREE_SOURCE_LOCK_PATH
        ? {
            lockEpoch: 3,
            predecessorLockEpoch: 2,
            predecessorPath: EPOCH_TWO_SOURCE_LOCK_PATH,
            predecessorRawSha256: EPOCH_TWO_RAW_SHA256,
            predecessorSchemaVersion: 2,
            schemaVersion: 3
          }
        : sourceLockPath === EPOCH_FOUR_SOURCE_LOCK_PATH
          ? {
              lockEpoch: 4,
              predecessorLockEpoch: 3,
              predecessorPath: EPOCH_THREE_SOURCE_LOCK_PATH,
              predecessorRawSha256: EPOCH_THREE_RAW_SHA256,
              predecessorSchemaVersion: 3,
              schemaVersion: 4
            }
          : sourceLockPath === EPOCH_FIVE_SOURCE_LOCK_PATH
            ? {
                lockEpoch: 5,
                predecessorLockEpoch: 4,
                predecessorPath: EPOCH_FOUR_SOURCE_LOCK_PATH,
                predecessorRawSha256: EPOCH_FOUR_RAW_SHA256,
                predecessorSchemaVersion: 4,
                schemaVersion: 5
              }
            : null
  if (epoch === null) {
    fail('INVALID_ARGUMENTS', 'Successor store authority requires a fixed successor lock')
  }
  const repository = path.resolve(repositoryRoot)
  const successorFile = path.join(repository, ...sourceLockPath.split('/'))
  const predecessorFile = path.join(repository, ...epoch.predecessorPath.split('/'))
  const successorRecord = readRegularJsonFile(
    successorFile,
    'INVALID_SOURCE_LOCK',
    'Successor source lock is unavailable or invalid'
  )
  const predecessorRecord = readRegularJsonFile(
    predecessorFile,
    'INVALID_SOURCE_LOCK',
    'Predecessor source lock is unavailable or invalid'
  )
  const successor = successorRecord.value
  const predecessor = predecessorRecord.value
  if (
    successor?.schemaVersion !== epoch.schemaVersion ||
    successor?.lockEpoch !== epoch.lockEpoch ||
    !['acquiring', 'patching', 'complete'].includes(successor.state) ||
    !exactObject(successor.predecessor, ['path', 'sha256']) ||
    successor.predecessor.path !== epoch.predecessorPath ||
    successor.predecessor.sha256 !== epoch.predecessorRawSha256 ||
    sha256Bytes(predecessorRecord.bytes) !== epoch.predecessorRawSha256 ||
    predecessor?.schemaVersion !== epoch.predecessorSchemaVersion ||
    predecessor?.lockEpoch !== epoch.predecessorLockEpoch ||
    predecessor?.state !== 'complete' ||
    canonicalJson(successor.source) !== canonicalJson(predecessor.source) ||
    canonicalJson(successor.toolchain) !== canonicalJson(predecessor.toolchain) ||
    canonicalJson(successor.pristine) !== canonicalJson(predecessor.pristine) ||
    canonicalJson(successor.license) !== canonicalJson(predecessor.license)
  ) {
    fail('INVALID_SOURCE_LOCK', 'Successor store source-lock lineage is not exact')
  }
  validateSourceLock({
    lock: predecessor,
    mode: 'patch-prefix',
    repositoryRoot: repository,
    sourceLockPath: epoch.predecessorPath,
    through: path.posix.basename(predecessor.patches.at(-1).file)
  })
  validateSourceLock({
    lock: successor,
    mode:
      successor.state === 'complete' || successor.state === 'patching'
        ? 'patch-prefix'
        : 'acquisition',
    repositoryRoot: repository,
    sourceLockPath,
    through:
      successor.state === 'complete' || successor.state === 'patching'
        ? path.posix.basename(successor.patches.at(-1).file)
        : null
  })
  return {
    predecessor,
    predecessorSourceLockDigest: canonicalSourceLockDigest(predecessor),
    sourceLock: successor,
    sourceLockDigest: canonicalSourceLockDigest(successor)
  }
}

function fsyncDirectory(directory) {
  const descriptor = fs.openSync(directory, 'r')
  try {
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
}

function promoteVerifiedStore(candidateStore, storePath) {
  const parent = path.dirname(storePath)
  const previousStore = path.join(
    parent,
    `.store-previous-${process.pid}-${crypto.randomBytes(12).toString('hex')}`
  )
  const hadPrevious = fs.existsSync(storePath)
  if (hadPrevious) fs.renameSync(storePath, previousStore)
  try {
    fs.renameSync(candidateStore, storePath)
    fsyncDirectory(parent)
  } catch (error) {
    if (hadPrevious && !fs.existsSync(storePath) && fs.existsSync(previousStore)) {
      fs.renameSync(previousStore, storePath)
      fsyncDirectory(parent)
    }
    throw error
  }
  if (hadPrevious) fs.rmSync(previousStore, { force: true, recursive: true })
  fsyncDirectory(parent)
}

function validateLinkedStore({
  cacheRoot,
  contentVerification = createStoreContentVerificationCache(),
  predecessorReceipt = null,
  predecessorSourceLockDigest,
  receipt,
  sourceLockDigest,
  storePath
}) {
  requireRegularDirectory(storePath, 'PNPM_STORE_INVALID', 'Successor pnpm store is not regular')
  const entries = fs
    .readdirSync(storePath, { withFileTypes: true })
    .sort((left, right) => compareCodePoints(left.name, right.name))
  if (
    entries.length !== 2 ||
    entries[0]?.name !== STORE_RECEIPT ||
    !entries[0].isFile() ||
    entries[0].isSymbolicLink() ||
    entries[1]?.name !== 'v3' ||
    !entries[1].isSymbolicLink()
  ) {
    fail('PNPM_STORE_INVALID', 'Successor pnpm store surface is not closed')
  }
  const predecessorStore = storePathForDigest(cacheRoot, predecessorSourceLockDigest)
  requireRegularDirectory(
    predecessorStore,
    'PNPM_STORE_CACHE_MISS',
    'Predecessor pnpm store is unavailable'
  )
  const verifiedPredecessorReceipt =
    predecessorReceipt ?? readStoreReceipt(predecessorStore, predecessorSourceLockDigest)
  const predecessorV3 = path.join(predecessorStore, 'v3')
  let predecessorV3Entry
  let predecessorV3Target
  try {
    predecessorV3Entry = fs.lstatSync(predecessorV3)
    predecessorV3Target = fs.statSync(predecessorV3)
  } catch {
    fail('PNPM_STORE_INVALID', 'Predecessor pnpm content directory is unavailable')
  }
  if (
    !predecessorV3Target.isDirectory() ||
    (verifiedPredecessorReceipt.schemaVersion === 1 &&
      (!predecessorV3Entry.isDirectory() || predecessorV3Entry.isSymbolicLink())) ||
    (verifiedPredecessorReceipt.schemaVersion === 2 && !predecessorV3Entry.isSymbolicLink())
  ) {
    fail('PNPM_STORE_INVALID', 'Predecessor pnpm content authority is invalid')
  }
  const linkPath = path.join(storePath, 'v3')
  const expectedTarget = path.relative(storePath, predecessorV3)
  let linkTargetBefore
  let resolvedBefore
  let targetStatsBefore
  try {
    linkTargetBefore = fs.readlinkSync(linkPath)
    resolvedBefore = fs.realpathSync(linkPath)
    targetStatsBefore = fs.statSync(linkPath)
  } catch {
    fail('PNPM_STORE_INVALID', 'Successor pnpm content link is unavailable')
  }
  const pnpmStoreRoot = path.join(cacheRoot, 'pnpm-store')
  let realPnpmStoreRoot
  let realPredecessorV3
  try {
    realPnpmStoreRoot = fs.realpathSync(pnpmStoreRoot)
    realPredecessorV3 = fs.realpathSync(predecessorV3)
  } catch {
    fail('PNPM_STORE_INVALID', 'pnpm store containment cannot be verified')
  }
  if (
    path.isAbsolute(linkTargetBefore) ||
    linkTargetBefore !== expectedTarget ||
    path.resolve(storePath, linkTargetBefore) !== path.resolve(predecessorV3) ||
    resolvedBefore !== realPredecessorV3 ||
    !isInside(realPnpmStoreRoot, resolvedBefore) ||
    !targetStatsBefore.isDirectory()
  ) {
    fail('PNPM_STORE_INVALID', 'Successor pnpm content link changed authority')
  }
  if (
    !exactObject(receipt, [
      'contentDigest',
      'files',
      'predecessorSourceLockDigest',
      'schemaVersion',
      'sharedContentTarget',
      'sourceLockDigest'
    ]) ||
    receipt.schemaVersion !== 2 ||
    receipt.sourceLockDigest !== sourceLockDigest ||
    receipt.predecessorSourceLockDigest !== predecessorSourceLockDigest ||
    receipt.sharedContentTarget !== expectedTarget ||
    receipt.contentDigest !== verifiedPredecessorReceipt.contentDigest ||
    receipt.files !== verifiedPredecessorReceipt.files ||
    !SHA256_PATTERN.test(receipt.contentDigest) ||
    !Number.isSafeInteger(receipt.files) ||
    receipt.files <= 0
  ) {
    fail('PNPM_STORE_CACHE_MISS', 'Successor pnpm store receipt is invalid')
  }
  const actual = contentVerification.verify({
    excludedBasename: null,
    identityKey: `${resolvedBefore}\0${targetStatsBefore.dev}\0${targetStatsBefore.ino}\0v3`,
    root: predecessorV3,
    rootPrefix: 'v3'
  })
  let linkTargetAfter
  let resolvedAfter
  let targetStatsAfter
  try {
    linkTargetAfter = fs.readlinkSync(linkPath)
    resolvedAfter = fs.realpathSync(linkPath)
    targetStatsAfter = fs.statSync(linkPath)
  } catch {
    fail('PNPM_STORE_INVALID', 'Successor pnpm content link was swapped')
  }
  if (
    linkTargetAfter !== linkTargetBefore ||
    resolvedAfter !== resolvedBefore ||
    targetStatsAfter.dev !== targetStatsBefore.dev ||
    targetStatsAfter.ino !== targetStatsBefore.ino
  ) {
    fail('PNPM_STORE_INVALID', 'Successor pnpm content link was swapped')
  }
  if (actual.digest !== receipt.contentDigest || actual.files !== receipt.files) {
    fail('PNPM_STORE_DIGEST_MISMATCH', 'Successor pnpm store bytes drifted')
  }
  return { actual, receipt, resolvedTarget: resolvedAfter }
}

function readStoreReceipt(
  storePath,
  sourceLockDigest,
  {
    cacheRoot = null,
    contentVerification = createStoreContentVerificationCache(),
    linkedContentAuthority = false,
    predecessorReceipt = null,
    predecessorSourceLockDigest = null
  } = {}
) {
  const receiptPath = path.join(storePath, STORE_RECEIPT)
  let receipt
  try {
    receipt = readRegularJsonFile(
      receiptPath,
      'PNPM_STORE_CACHE_MISS',
      'Offline pnpm store receipt is missing'
    ).value
  } catch {
    fail('PNPM_STORE_CACHE_MISS', 'Offline pnpm store receipt is missing')
  }
  if (receipt?.schemaVersion === 2) {
    if (typeof cacheRoot !== 'string' || !SHA256_PATTERN.test(predecessorSourceLockDigest ?? '')) {
      fail('PNPM_STORE_CACHE_MISS', 'Successor pnpm store authority is unavailable')
    }
    return validateLinkedStore({
      cacheRoot,
      contentVerification,
      predecessorReceipt,
      predecessorSourceLockDigest,
      receipt,
      sourceLockDigest,
      storePath
    }).receipt
  }
  requireRegularDirectory(storePath, 'PNPM_STORE_INVALID', 'pnpm store is not regular')
  if (
    !exactObject(receipt, ['contentDigest', 'files', 'schemaVersion', 'sourceLockDigest']) ||
    receipt.schemaVersion !== 1 ||
    receipt.sourceLockDigest !== sourceLockDigest ||
    !SHA256_PATTERN.test(receipt.contentDigest) ||
    !Number.isSafeInteger(receipt.files) ||
    receipt.files <= 0
  ) {
    fail('PNPM_STORE_CACHE_MISS', 'Offline pnpm store receipt is invalid')
  }
  let contentRoot = storePath
  let excludedBasename = STORE_RECEIPT
  let rootPrefix = ''
  if (linkedContentAuthority) {
    const entries = fs
      .readdirSync(storePath, { withFileTypes: true })
      .sort((left, right) => compareCodePoints(left.name, right.name))
    if (
      entries.length !== 2 ||
      entries[0]?.name !== STORE_RECEIPT ||
      !entries[0].isFile() ||
      entries[0].isSymbolicLink() ||
      entries[1]?.name !== 'v3' ||
      !entries[1].isDirectory() ||
      entries[1].isSymbolicLink()
    ) {
      fail('PNPM_STORE_INVALID', 'Root predecessor pnpm store surface is not closed')
    }
    contentRoot = path.join(storePath, 'v3')
    excludedBasename = null
    rootPrefix = 'v3'
  }
  const contentStats = fs.statSync(contentRoot)
  const resolvedContentRoot = fs.realpathSync(contentRoot)
  const actual = contentVerification.verify({
    excludedBasename,
    identityKey: `${resolvedContentRoot}\0${contentStats.dev}\0${contentStats.ino}\0${rootPrefix}`,
    root: contentRoot,
    rootPrefix
  })
  if (actual.digest !== receipt.contentDigest || actual.files !== receipt.files) {
    fail('PNPM_STORE_DIGEST_MISMATCH', 'Offline pnpm store bytes drifted')
  }
  return receipt
}

function resolveVerifiedPredecessorStore(
  cacheRoot,
  repositoryRoot,
  authority,
  contentVerification = createStoreContentVerificationCache()
) {
  const predecessorStore = storePathForDigest(cacheRoot, authority.predecessorSourceLockDigest)
  requireClosedStoreKey(
    path.dirname(predecessorStore),
    'PNPM_STORE_INVALID',
    'Predecessor pnpm store key is not closed'
  )
  if (authority.predecessor.schemaVersion === 1) {
    return {
      predecessorReceipt: readStoreReceipt(predecessorStore, authority.predecessorSourceLockDigest, {
        contentVerification,
        linkedContentAuthority: true
      }),
      predecessorStore
    }
  }
  if (
    ![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29].includes(
      authority.predecessor.schemaVersion
    )
  ) {
    fail('PNPM_STORE_CACHE_MISS', 'Predecessor pnpm store authority is unsupported')
  }

  const ancestorAuthority = validateStoreLockAuthority(
    repositoryRoot,
    authority.sourceLock.predecessor.path
  )
  if (ancestorAuthority.sourceLockDigest !== authority.predecessorSourceLockDigest) {
    fail('INVALID_SOURCE_LOCK', 'Predecessor pnpm store lineage is not exact')
  }
  const ancestorReceipt = resolveVerifiedPredecessorStore(
    cacheRoot,
    repositoryRoot,
    ancestorAuthority,
    contentVerification
  ).predecessorReceipt
  return {
    predecessorReceipt: readStoreReceipt(predecessorStore, authority.predecessorSourceLockDigest, {
      cacheRoot,
      contentVerification,
      predecessorReceipt: ancestorReceipt,
      predecessorSourceLockDigest: ancestorAuthority.predecessorSourceLockDigest
    }),
    predecessorStore
  }
}

export function promotePredecessorPnpmStore({
  cacheRoot,
  contentVerification = createStoreContentVerificationCache(),
  postPromotionContentVerification = createStoreContentVerificationCache(),
  repositoryRoot,
  sourceLockPath
} = {}) {
  if (typeof cacheRoot !== 'string' || typeof repositoryRoot !== 'string') {
    fail('INVALID_ARGUMENTS', 'Successor store promotion invocation is incomplete')
  }
  const repository = assertSafeProductionPath(repositoryRoot)
  const cache = assertSafeProductionPath(cacheRoot)
  const authority = validateStoreLockAuthority(repository, sourceLockPath)
  const preflightContentVerification = contentVerification
  const { predecessorReceipt, predecessorStore } = resolveVerifiedPredecessorStore(
    cache,
    repository,
    authority,
    preflightContentVerification
  )
  const before = {
    digest: predecessorReceipt.contentDigest,
    files: predecessorReceipt.files
  }

  const storePath = storePathForDigest(cache, authority.sourceLockDigest)
  const storeKeyPath = path.dirname(storePath)
  if (pathExistsLexically(storeKeyPath)) {
    let existing
    try {
      requireClosedStoreKey(
        storeKeyPath,
        'PNPM_STORE_COLLISION',
        'Successor pnpm store key collided'
      )
      existing = validateLinkedStore({
        cacheRoot: cache,
        contentVerification: postPromotionContentVerification,
        predecessorReceipt,
        predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
        receipt: readRegularJsonFile(
          path.join(storePath, STORE_RECEIPT),
          'PNPM_STORE_CACHE_MISS',
          'Successor pnpm store receipt is missing'
        ).value,
        sourceLockDigest: authority.sourceLockDigest,
        storePath
      })
    } catch (error) {
      if (error?.code === 'PNPM_STORE_CACHE_MISS') {
        fail('PNPM_STORE_COLLISION', 'Successor pnpm store key collided')
      }
      throw error
    }
    const after = existing.actual
    if (after.digest !== before.digest || after.files !== before.files) {
      fail('PNPM_STORE_DIGEST_MISMATCH', 'Predecessor pnpm store changed during promotion')
    }
    return {
      action: 'promote-predecessor-store',
      mode: 'offline',
      predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
      receipt: existing.receipt,
      schemaVersion: 2,
      sourceLockDigest: authority.sourceLockDigest,
      status: 'pass',
      storePath,
      verification: { after, before }
    }
  }

  const pnpmStoreRoot = path.join(cache, 'pnpm-store')
  fs.mkdirSync(pnpmStoreRoot, { recursive: true })
  requireRegularDirectory(
    pnpmStoreRoot,
    'PNPM_STORE_INVALID',
    'pnpm store authority root is not regular'
  )
  const candidateKeyPath = fs.mkdtempSync(
    path.join(pnpmStoreRoot, `.epoch-${authority.sourceLock.lockEpoch}-candidate-`)
  )
  const candidateStore = path.join(candidateKeyPath, 'store')
  let promoted = false
  try {
    fs.mkdirSync(candidateStore)
    const predecessorV3 = path.join(predecessorStore, 'v3')
    const linkTarget = path.relative(candidateStore, predecessorV3)
    if (path.isAbsolute(linkTarget) || linkTarget.length === 0) {
      fail('PNPM_STORE_INVALID', 'Successor pnpm content target is not relative')
    }
    fs.symlinkSync(linkTarget, path.join(candidateStore, 'v3'), 'dir')
    const receipt = {
      contentDigest: before.digest,
      files: before.files,
      predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: linkTarget,
      sourceLockDigest: authority.sourceLockDigest
    }
    fs.writeFileSync(path.join(candidateStore, STORE_RECEIPT), `${JSON.stringify(receipt)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600
    })
    validateLinkedStore({
      cacheRoot: cache,
      contentVerification: preflightContentVerification,
      predecessorReceipt,
      predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
      receipt,
      sourceLockDigest: authority.sourceLockDigest,
      storePath: candidateStore
    })
    fsyncDirectory(candidateStore)
    fsyncDirectory(candidateKeyPath)
    fs.renameSync(candidateKeyPath, storeKeyPath)
    promoted = true
    fsyncDirectory(pnpmStoreRoot)
    const verified = validateLinkedStore({
      cacheRoot: cache,
      contentVerification: postPromotionContentVerification,
      predecessorReceipt,
      predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
      receipt,
      sourceLockDigest: authority.sourceLockDigest,
      storePath
    })
    const after = verified.actual
    if (after.digest !== before.digest || after.files !== before.files) {
      fail('PNPM_STORE_DIGEST_MISMATCH', 'Predecessor pnpm store changed during promotion')
    }
    return {
      action: 'promote-predecessor-store',
      mode: 'offline',
      predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
      receipt: verified.receipt,
      schemaVersion: 2,
      sourceLockDigest: authority.sourceLockDigest,
      status: 'pass',
      storePath,
      verification: { after, before }
    }
  } catch (error) {
    if (promoted && pathExistsLexically(storeKeyPath)) {
      fs.rmSync(storeKeyPath, { force: true, recursive: true })
      fsyncDirectory(pnpmStoreRoot)
      promoted = false
    }
    if (error instanceof UpstreamAcquisitionError) throw error
    if (pathExistsLexically(storeKeyPath)) {
      fail('PNPM_STORE_COLLISION', 'Successor pnpm store key collided')
    }
    throw error
  } finally {
    if (!promoted && fs.existsSync(candidateKeyPath)) {
      fs.rmSync(candidateKeyPath, { force: true, recursive: true })
    }
  }
}

export function promotePredecessorPnpmStoreChain({ cacheRoot, repositoryRoot } = {}) {
  const contentVerification = createStoreContentVerificationCache()
  const postPromotionContentVerification = createStoreContentVerificationCache()
  const promotions = SUCCESSOR_SOURCE_LOCK_PATHS.map((sourceLockPath) =>
    promotePredecessorPnpmStore({
      cacheRoot,
      contentVerification,
      postPromotionContentVerification,
      repositoryRoot,
      sourceLockPath
    })
  )
  return {
    action: 'promote-predecessor-store-chain',
    mode: 'offline',
    promotions,
    schemaVersion: 1,
    status: 'pass',
    throughEpoch: 27
  }
}

export function resolveVerifiedPnpmStore({ cacheRoot, repositoryRoot, sourceLockPath } = {}) {
  if (typeof cacheRoot !== 'string' || typeof repositoryRoot !== 'string') {
    fail('INVALID_ARGUMENTS', 'Successor store verification invocation is incomplete')
  }
  const repository = assertSafeProductionPath(repositoryRoot)
  const cache = assertSafeProductionPath(cacheRoot)
  const authority = validateStoreLockAuthority(repository, sourceLockPath)
  const contentVerification = createStoreContentVerificationCache()
  const { predecessorReceipt } = resolveVerifiedPredecessorStore(
    cache,
    repository,
    authority,
    contentVerification
  )
  const storePath = storePathForDigest(cache, authority.sourceLockDigest)
  requireClosedStoreKey(
    path.dirname(storePath),
    'PNPM_STORE_INVALID',
    'Successor pnpm store key is not closed'
  )
  const receipt = readStoreReceipt(storePath, authority.sourceLockDigest, {
    cacheRoot: cache,
    contentVerification,
    predecessorReceipt,
    predecessorSourceLockDigest: authority.predecessorSourceLockDigest
  })
  return {
    contentDigest: receipt.contentDigest,
    files: receipt.files,
    mode: 'offline',
    predecessorSourceLockDigest: authority.predecessorSourceLockDigest,
    schemaVersion: 2,
    sourceLockDigest: authority.sourceLockDigest,
    status: 'pass',
    storePath
  }
}

function defaultBootstrapDriver(request) {
  const result = spawnSync(request.command, request.args, {
    ...request.options,
    maxBuffer: 64 * 1024 * 1024
  })
  return {
    error: result.error,
    exitCode: result.status,
    stderr: result.stderr ?? '',
    stdout: result.stdout ?? ''
  }
}

function verifyBootstrapVersion(repositoryRoot, mode) {
  const result = defaultBootstrapDriver({
    args: [
      path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
      `--mode=${mode}`,
      '--version'
    ],
    command: process.execPath,
    options: {
      cwd: repositoryRoot,
      encoding: 'utf8',
      shell: false
    }
  })
  if (
    result.error !== undefined ||
    result.exitCode !== 0 ||
    result.stdout !== `${PINNED_PNPM_VERSION}\n`
  ) {
    fail('PNPM_BOOTSTRAP_VERSION_MISMATCH', 'Acquisition bootstrap is not exact pnpm 9.15.4')
  }
  return PINNED_PNPM_VERSION
}

function validateStoreSourceLock(sourceLock, repositoryRoot) {
  if (
    !isPlainObject(sourceLock) ||
    !['acquiring', 'patching', 'complete'].includes(sourceLock.state) ||
    !isPlainObject(sourceLock.pristine) ||
    !isPlainObject(sourceLock.license)
  ) {
    fail('INVALID_SOURCE_LOCK', 'pnpm store requires acquired source-lock evidence')
  }
  verifyImportedPristine(repositoryRoot, sourceLock)
  const licensePath = path.join(repositoryRoot, ...sourceLock.license.path.split('/'))
  if (sha256File(licensePath) !== sourceLock.license.sha256) {
    fail('IMPORTED_PRISTINE_MISMATCH', 'Imported license drifted from source lock')
  }
}

export function verifyPnpmStore({
  bootstrapDriver = defaultBootstrapDriver,
  cacheRoot,
  digestDriver = ({ excludedBasename, root, rootPrefix }) =>
    digestDirectory(root, excludedBasename, rootPrefix),
  mode,
  repositoryRoot,
  sourceLock
} = {}) {
  if (
    !['online', 'offline'].includes(mode) ||
    typeof bootstrapDriver !== 'function' ||
    typeof digestDriver !== 'function' ||
    typeof cacheRoot !== 'string' ||
    typeof repositoryRoot !== 'string'
  ) {
    fail('INVALID_ARGUMENTS', 'pnpm store verification invocation is invalid')
  }
  const repository = assertSafeProductionPath(repositoryRoot)
  const cache = assertSafeProductionPath(cacheRoot)
  validateStoreSourceLock(sourceLock, repository)
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  const preflightContentVerification = createStoreContentVerificationCache(digestDriver)
  let predecessorReceipt = null
  let predecessorSourceLockDigest = null
  if (
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30].includes(
      sourceLock?.schemaVersion
    )
  ) {
    if (mode !== 'offline') {
      fail('INVALID_ARGUMENTS', 'Successor pnpm stores are offline predecessor aliases only')
    }
    const sourceLockPath =
      sourceLock.schemaVersion === 30
        ? EPOCH_THIRTY_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 29
        ? EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 28
        ? EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 27
        ? EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 26
        ? EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 25
        ? EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 24
        ? EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 23
        ? EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 22
        ? EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 21
        ? EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 20
        ? EPOCH_TWENTY_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 19
        ? EPOCH_NINETEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 18
        ? EPOCH_EIGHTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 17
        ? EPOCH_SEVENTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 16
        ? EPOCH_SIXTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 15
        ? EPOCH_FIFTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 14
        ? EPOCH_FOURTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 13
        ? EPOCH_THIRTEEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 12
        ? EPOCH_TWELVE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 11
        ? EPOCH_ELEVEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 10
        ? EPOCH_TEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 9
        ? EPOCH_NINE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 8
        ? EPOCH_EIGHT_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 7
        ? EPOCH_SEVEN_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 6
        ? EPOCH_SIX_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 5
          ? EPOCH_FIVE_SOURCE_LOCK_PATH
        : sourceLock.schemaVersion === 4
          ? EPOCH_FOUR_SOURCE_LOCK_PATH
          : sourceLock.schemaVersion === 3
            ? EPOCH_THREE_SOURCE_LOCK_PATH
            : EPOCH_TWO_SOURCE_LOCK_PATH
    const authority = validateStoreLockAuthority(repository, sourceLockPath)
    if (canonicalSourceLockDigest(authority.sourceLock) !== sourceLockDigest) {
      fail('INVALID_SOURCE_LOCK', 'Successor pnpm store input is not the fixed successor lock')
    }
    predecessorSourceLockDigest = authority.predecessorSourceLockDigest
    predecessorReceipt = resolveVerifiedPredecessorStore(
      cache,
      repository,
      authority,
      preflightContentVerification
    ).predecessorReceipt
  }
  const storePath = path.join(cache, 'pnpm-store', sourceLockDigest, 'store')
  let receipt = null
  let candidateStore = null
  if (mode === 'offline') {
    if (!fs.existsSync(storePath)) {
      fail('PNPM_STORE_CACHE_MISS', 'Offline source-lock keyed pnpm store is missing')
    }
    receipt = readStoreReceipt(storePath, sourceLockDigest, {
      cacheRoot: cache,
      contentVerification: preflightContentVerification,
      predecessorReceipt,
      predecessorSourceLockDigest
    })
  }

  const temporaryRoot = makeTemporaryDirectory(path.join(cache, 'pnpm-work'), '.verification-')
  try {
    const sourceRoot = path.join(repository, ...PRISTINE_ROOT_PATH.split('/'))
    const temporarySource = path.join(temporaryRoot, 'source')
    fs.cpSync(sourceRoot, temporarySource, buildOfflineReplayCopyOptions())
    let invocationStore = storePath
    if (mode === 'online') {
      const storeParent = path.dirname(storePath)
      fs.mkdirSync(storeParent, { recursive: true })
      candidateStore = fs.mkdtempSync(path.join(storeParent, '.store-candidate-'))
      if (fs.existsSync(storePath)) {
        readStoreReceipt(storePath, sourceLockDigest, {
          cacheRoot: cache,
          contentVerification: preflightContentVerification,
          predecessorReceipt,
          predecessorSourceLockDigest
        })
        fs.rmSync(candidateStore, { force: true, recursive: true })
        fs.cpSync(storePath, candidateStore, buildOfflineReplayCopyOptions())
        fs.unlinkSync(path.join(candidateStore, STORE_RECEIPT))
      }
      invocationStore = candidateStore
    }
    const pnpmArgs =
      mode === 'online'
        ? [
            '--dir',
            temporarySource,
            'fetch',
            '--force',
            '--frozen-lockfile',
            '--store-dir',
            invocationStore
          ]
        : [
            '--dir',
            temporarySource,
            'install',
            '--offline',
            '--frozen-lockfile',
            '--side-effects-cache=false',
            '--store-dir',
            invocationStore
          ]
    const request = {
      args: [
        path.join(repository, 'scripts/paperclip/bootstrap-pnpm.mjs'),
        `--mode=${mode}`,
        '--',
        ...pnpmArgs
      ],
      command: process.execPath,
      options: {
        cwd: repository,
        encoding: 'utf8',
        shell: false
      }
    }
    const result = bootstrapDriver(request)
    if (mode === 'offline') {
      readStoreReceipt(storePath, sourceLockDigest, {
        cacheRoot: cache,
        contentVerification: createStoreContentVerificationCache(digestDriver),
        predecessorReceipt,
        predecessorSourceLockDigest
      })
    }
    if (result?.error !== undefined || result?.exitCode !== 0) {
      fail('PNPM_STORE_BOOTSTRAP_FAILED', 'Locked pnpm store command failed')
    }
    if (mode === 'online') {
      const contents = digestDirectory(invocationStore, STORE_RECEIPT)
      if (contents.files === 0) {
        fail('PNPM_STORE_INVALID', 'Online pnpm fetch produced an empty store')
      }
      receipt = {
        contentDigest: contents.digest,
        files: contents.files,
        schemaVersion: 1,
        sourceLockDigest
      }
      fs.writeFileSync(path.join(invocationStore, STORE_RECEIPT), `${JSON.stringify(receipt)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600
      })
      promoteVerifiedStore(invocationStore, storePath)
      candidateStore = null
    }
    return {
      schemaVersion: receipt.schemaVersion,
      status: 'pass',
      mode,
      ...(predecessorSourceLockDigest === null ? {} : { predecessorSourceLockDigest }),
      receipt,
      sourceLockDigest,
      storePath
    }
  } finally {
    if (candidateStore !== null) {
      fs.rmSync(candidateStore, { force: true, recursive: true })
    }
    fs.rmSync(temporaryRoot, { force: true, recursive: true })
  }
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  try {
    const selection = parseArguments(process.argv.slice(2))
    assertSafeProductionPath(repositoryRoot)
    const sourceLockPath = selection.sourceLockPath ?? 'vendor/paperclip/paperclip.source-lock.json'
    const sourceLock = loadSourceLock(path.join(repositoryRoot, ...sourceLockPath.split('/')))
    const cacheRoot = path.join(repositoryRoot, '.cache/paperclip')
    let report
    if (selection.action === 'verify-active') {
      validateSourceLock({
        lock: sourceLock,
        mode: 'release',
        repositoryRoot,
        sourceLockPath,
        through: null
      })
      const acquisitionLock = proposedPatchingLock(
        sourceLock,
        sourceLock.pristine,
        sourceLock.license
      )
      const pnpmVersion = verifyBootstrapVersion(repositoryRoot, selection.mode)
      const source = acquireSourceSnapshot({
        action: 'verify-only',
        cacheRoot,
        mode: selection.mode,
        repositoryRoot,
        sourceLock: acquisitionLock
      })
      const pnpmStore = verifyPnpmStore({
        cacheRoot,
        mode: selection.mode,
        repositoryRoot,
        sourceLock
      })
      report = {
        schemaVersion: 1,
        status: 'pass',
        action: selection.action,
        mode: selection.mode,
        sourceLockDigest: canonicalSourceLockDigest(sourceLock),
        pnpmVersion,
        source,
        pnpmStore
      }
    } else if (selection.action === 'import-only' || selection.action === 'verify-only') {
      const pnpmVersion = verifyBootstrapVersion(repositoryRoot, selection.mode)
      report = {
        ...acquireSourceSnapshot({
          ...selection,
          cacheRoot,
          repositoryRoot,
          sourceLock
        }),
        pnpmVersion
      }
    } else if (selection.action === 'promote-predecessor-store') {
      report = promotePredecessorPnpmStore({
        cacheRoot,
        repositoryRoot,
        sourceLockPath
      })
    } else if (selection.action === 'promote-predecessor-store-chain') {
      report = promotePredecessorPnpmStoreChain({ cacheRoot, repositoryRoot })
    } else {
      report = verifyPnpmStore({
        cacheRoot,
        mode: selection.mode,
        repositoryRoot,
        sourceLock
      })
    }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_ACQUISITION_ERROR'
    const report = error?.report ?? {
      schemaVersion: 1,
      status: 'fail',
      code,
      message: error?.message ?? 'Unexpected Paperclip acquisition failure'
    }
    process.stderr.write(`${JSON.stringify(report)}\n`)
    process.exitCode = code === 'INVALID_ARGUMENTS' ? 2 : 1
  }
}
