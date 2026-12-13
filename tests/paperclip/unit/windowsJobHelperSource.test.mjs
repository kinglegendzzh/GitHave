import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const helperPath = path.join(repositoryRoot, 'native/paperclip-job-object-helper/main.cc')

const EXPECTED_PROTOCOL_CONTRACT = Object.freeze({
  schemaVersion: 1,
  frameMagic: 'GHPJ',
  frameVersion: 1,
  maxFrameBytes: 1024,
  runtimeEntryIds: ['postgres', 'sidecar'],
  fields: [
    'protocolVersion',
    'runtimeEntryId',
    'port',
    'sessionId',
    'launchNonce',
    'runtimeManifestDigest',
    'userDataVolumeSerial',
    'userDataFileId',
    'controlHandle',
    'secretPipeHandle'
  ]
})

const FORBIDDEN_AUTHORITY = Object.freeze([
  'executable',
  'command',
  'shell',
  'env',
  'userDataPath',
  'manifestPath',
  'pidToAttach'
])

function extractContract(source) {
  const match = source.match(
    /kProtocolContractJson\[\]\s*=\s*R"githave\(([\s\S]*?)\)githave";/
  )
  assert.ok(match, 'helper must expose its closed framed protocol as kProtocolContractJson')
  return JSON.parse(match[1])
}

function indexOfOrFail(source, token) {
  const index = source.indexOf(token)
  assert.notEqual(index, -1, `helper source must contain ${token}`)
  return index
}

test('Windows Job helper source is a closed suspended-launch tree supervisor', () => {
  assert.ok(
    fs.existsSync(helperPath),
    'native/paperclip-job-object-helper/main.cc must implement the locked Windows helper'
  )

  const source = fs.readFileSync(helperPath, 'utf8')
  const contract = extractContract(source)
  assert.deepEqual(contract, EXPECTED_PROTOCOL_CONTRACT)
  assert.deepEqual(Object.keys(contract).sort(), Object.keys(EXPECTED_PROTOCOL_CONTRACT).sort())
  assert.deepEqual([...contract.fields].sort(), [...new Set(contract.fields)].sort())

  for (const forbidden of FORBIDDEN_AUTHORITY) {
    assert.ok(!contract.fields.includes(forbidden), `protocol must not accept ${forbidden}`)
  }

  assert.match(source, /static_assert\(sizeof\(LaunchFrameV1\)\s*<=\s*kMaxFrameBytes\)/)
  assert.match(source, /frame\.frameBytes\s*==\s*sizeof\(LaunchFrameV1\)/)
  assert.match(source, /frame\.protocolVersion\s*==\s*kFrameVersion/)
  assert.match(source, /frame\.port\s*>\s*0/)
  assert.match(source, /frame\.port\s*<=\s*65535/)
  assert.match(source, /ValidateClosedSessionId\(frame\.sessionId\)/)
  assert.match(source, /ValidateLowerHex\(frame\.launchNonce,\s*64\)/)
  assert.match(source, /ValidateLowerHex\(frame\.runtimeManifestDigest,\s*64\)/)
  assert.match(source, /ValidateLowerHex\(frame\.userDataFileId,\s*32\)/)
  assert.match(source, /ValidateInheritedHandle\(frame\.controlHandle\)/)
  assert.match(source, /ValidateInheritedHandle\(frame\.secretPipeHandle\)/)

  assert.match(source, /GetModuleFileNameW\(/)
  assert.match(source, /kRuntimeManifestFileName\[\]\s*=\s*L"paperclip-runtime-manifest\.json"/)
  assert.match(source, /VerifyManifestDigest\([^;]+frame\.runtimeManifestDigest/)
  assert.match(source, /ResolveFixedRuntimeEntry\([^;]+frame\.runtimeEntryId/)
  assert.doesNotMatch(source, /\b(?:argv|lpCmdLine)\b/)
  assert.doesNotMatch(source, /\b(?:ShellExecute|WinExec|_wspawn|system|OpenProcess)\s*\(/)
  assert.doesNotMatch(source, /\b(?:cmd\.exe|powershell(?:\.exe)?|taskkill)\b/i)

  const createIndex = indexOfOrFail(source, 'CreateProcessW(')
  const assignIndex = indexOfOrFail(source, 'AssignProcessToJobObject(')
  const resumeIndex = indexOfOrFail(source, 'ResumeThread(')
  assert.ok(createIndex < assignIndex, 'process must be created before it can be assigned')
  assert.ok(assignIndex < resumeIndex, 'process must be assigned to the Job before its thread resumes')
  assert.match(source.slice(createIndex, assignIndex), /CREATE_SUSPENDED/)
  assert.match(source, /JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE/)
  assert.match(source, /SetInformationJobObject\([^;]+JobObjectExtendedLimitInformation/)

  assert.match(source, /GetProcessTimes\(/)
  assert.match(source, /struct\s+ProcessIdentity\s*\{[\s\S]*processId[\s\S]*startTime/)
  assert.match(source, /WriteProcessIdentityFrame\(/)
  assert.match(source, /WaitForSingleObject\(/)
  assert.match(source, /QueryInformationJobObject\([^;]+JobObjectBasicAccountingInformation/)
  assert.match(source, /ActiveProcesses\s*==\s*0/)
  assert.match(source, /WriteConfirmedExitFrame\(/)
  assert.match(source, /CloseHandle\(jobHandle\)/)
})
