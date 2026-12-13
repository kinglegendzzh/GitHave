import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const matrixPath = path.join(repositoryRoot, 'config/paperclip-installer-targets.v1.json')

assert.equal(
  fs.existsSync(matrixPath),
  true,
  'P7-06B1 must provide config/paperclip-installer-targets.v1.json'
)

const matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'))
const sorted = (values) => [...values].sort()

function exactKeys(value, keys, label) {
  assert.equal(value !== null && typeof value === 'object' && !Array.isArray(value), true)
  assert.deepEqual(sorted(Object.keys(value)), sorted(keys), `${label} must be closed`)
  assert.equal(value.additionalProperties, false, `${label} must reject extra fields`)
}

function targetKey(target) {
  return `${target.platform}-${target.arch}`
}

const expectedTargets = {
  'darwin-arm64': {
    adapterId: 'darwin-signed-zip-v1',
    artifacts: [
      {
        appManifestIdentity: 'same_target_app_manifest',
        artifactRole: 'distribution',
        artifactType: 'dmg',
        nameTemplate: 'GitHave-Paperclip-${version}-darwin-arm64.dmg'
      },
      {
        appManifestIdentity: 'same_target_app_manifest',
        artifactRole: 'update',
        artifactType: 'zip',
        nameTemplate: 'GitHave-Paperclip-${version}-darwin-arm64.zip'
      }
    ],
    publisherPolicy: {
      policyId: 'darwin-developer-id-notarized-v1',
      requirements: [
        'developer_id_application',
        'developer_id_installer',
        'hardened_runtime',
        'notarized',
        'stapled'
      ],
      signatureKind: 'developer_id'
    }
  },
  'darwin-x64': {
    adapterId: 'darwin-signed-zip-v1',
    artifacts: [
      {
        appManifestIdentity: 'same_target_app_manifest',
        artifactRole: 'distribution',
        artifactType: 'dmg',
        nameTemplate: 'GitHave-Paperclip-${version}-darwin-x64.dmg'
      },
      {
        appManifestIdentity: 'same_target_app_manifest',
        artifactRole: 'update',
        artifactType: 'zip',
        nameTemplate: 'GitHave-Paperclip-${version}-darwin-x64.zip'
      }
    ],
    publisherPolicy: {
      policyId: 'darwin-developer-id-notarized-v1',
      requirements: [
        'developer_id_application',
        'developer_id_installer',
        'hardened_runtime',
        'notarized',
        'stapled'
      ],
      signatureKind: 'developer_id'
    }
  },
  'linux-arm64': {
    adapterId: 'linux-appimage-v1',
    artifacts: [
      {
        appManifestIdentity: 'runtime_manifest_digest',
        artifactRole: 'distribution_and_update',
        artifactType: 'appimage',
        nameTemplate: 'GitHave-Paperclip-${version}-linux-arm64.AppImage'
      }
    ],
    publisherPolicy: {
      policyId: 'linux-detached-publisher-signature-v1',
      requirements: ['artifact_checksum', 'detached_signature', 'publisher_identity'],
      signatureKind: 'detached_signature'
    }
  },
  'linux-x64': {
    adapterId: 'linux-appimage-v1',
    artifacts: [
      {
        appManifestIdentity: 'runtime_manifest_digest',
        artifactRole: 'distribution_and_update',
        artifactType: 'appimage',
        nameTemplate: 'GitHave-Paperclip-${version}-linux-x64.AppImage'
      }
    ],
    publisherPolicy: {
      policyId: 'linux-detached-publisher-signature-v1',
      requirements: ['artifact_checksum', 'detached_signature', 'publisher_identity'],
      signatureKind: 'detached_signature'
    }
  },
  'win32-x64': {
    adapterId: 'win32-nsis-x64-v1',
    artifacts: [
      {
        appManifestIdentity: 'runtime_manifest_digest',
        artifactRole: 'distribution_and_update',
        artifactType: 'nsis',
        nameTemplate: 'GitHave-Paperclip-${version}-win32-x64.exe'
      }
    ],
    publisherPolicy: {
      policyId: 'win32-authenticode-timestamped-v1',
      requirements: ['authenticode_publisher', 'certificate_thumbprint', 'timestamp'],
      signatureKind: 'authenticode'
    }
  }
}

test('defines only the five closed platform and architecture targets', () => {
  exactKeys(matrix, ['additionalProperties', 'schemaVersion', 'targets'], 'matrix')
  assert.equal(matrix.schemaVersion, 1)
  assert.equal(Array.isArray(matrix.targets), true)
  assert.deepEqual(sorted(matrix.targets.map(targetKey)), sorted(Object.keys(expectedTargets)))
  assert.equal(new Set(matrix.targets.map(targetKey)).size, 5)

  for (const target of matrix.targets) {
    exactKeys(
      target,
      [
        'adapterId',
        'additionalProperties',
        'arch',
        'artifacts',
        'platform',
        'publisherPolicy',
        'runtimeManifestBinding',
        'support'
      ],
      `target ${targetKey(target)}`
    )
    const expected = expectedTargets[targetKey(target)]
    assert.equal(target.adapterId, expected.adapterId)
    assert.deepEqual(
      target.artifacts.map((artifact) => ({
        appManifestIdentity: artifact.appManifestIdentity,
        artifactRole: artifact.artifactRole,
        artifactType: artifact.artifactType,
        nameTemplate: artifact.nameTemplate
      })),
      expected.artifacts
    )
    assert.deepEqual(
      {
        policyId: target.publisherPolicy.policyId,
        requirements: target.publisherPolicy.requirements,
        signatureKind: target.publisherPolicy.signatureKind
      },
      expected.publisherPolicy
    )
  }
})

test('locks artifact naming, manifest binding, publisher policy, and honest support state', () => {
  for (const target of matrix.targets) {
    const key = targetKey(target)
    exactKeys(
      target.runtimeManifestBinding,
      ['additionalProperties', 'artifactField', 'required'],
      `${key} runtime manifest binding`
    )
    assert.deepEqual(target.runtimeManifestBinding, {
      additionalProperties: false,
      artifactField: 'runtimeManifestDigest',
      required: true
    })
    exactKeys(
      target.publisherPolicy,
      ['additionalProperties', 'policyId', 'requirements', 'signatureKind'],
      `${key} publisher policy`
    )
    assert.equal(target.publisherPolicy.requirements.length > 0, true)
    assert.equal(
      new Set(target.publisherPolicy.requirements).size,
      target.publisherPolicy.requirements.length
    )
    exactKeys(target.support, ['additionalProperties', 'reason', 'state'], `${key} support state`)
    assert.deepEqual(target.support, {
      additionalProperties: false,
      reason: 'publisher_evidence_not_verified',
      state: 'Unknown'
    })

    for (const artifact of target.artifacts) {
      exactKeys(
        artifact,
        [
          'additionalProperties',
          'appManifestIdentity',
          'artifactRole',
          'artifactType',
          'nameTemplate'
        ],
        `${key} artifact`
      )
      assert.equal(artifact.nameTemplate.includes('${version}'), true)
      assert.equal(artifact.nameTemplate.includes(target.platform), true)
      assert.equal(artifact.nameTemplate.includes(target.arch), true)
      assert.equal(/universal|latest|unknown|tbd/iu.test(artifact.nameTemplate), false)
    }
  }

  for (const key of ['darwin-x64', 'darwin-arm64']) {
    const artifacts = matrix.targets.find((target) => targetKey(target) === key).artifacts
    assert.deepEqual(
      artifacts.map((artifact) => artifact.artifactType),
      ['dmg', 'zip']
    )
    assert.equal(artifacts[0].appManifestIdentity, artifacts[1].appManifestIdentity)
  }
})
