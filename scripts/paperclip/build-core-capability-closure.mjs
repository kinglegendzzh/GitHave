#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ts from 'typescript'
import { fileURLToPath } from 'node:url'

import { buildOfflineReplayCopyOptions } from './acquire-upstream.mjs'
import { createRuntimeSourceProfiles } from './runtime-source-profiles.mjs'
import { ACTIVE_SOURCE_LOCK_PATH } from './test-patches.mjs'
import { loadSourceLock } from './verify-source-lock.mjs'

const PROFILE_KEYS = Object.freeze(['authority', 'families', 'kind', 'schemaVersion', 'sourceTree'])
const FAMILY_KEYS = Object.freeze(['entries', 'family'])
const API_METHODS = Object.freeze({
  delete: 'DELETE',
  deleteWithBody: 'DELETE',
  get: 'GET',
  patch: 'PATCH',
  post: 'POST',
  postForm: 'POST',
  put: 'PUT'
})
const SERVER_METHODS = new Set(['delete', 'get', 'patch', 'post', 'put'])
const FAMILY_PATTERN = /^[a-z][a-z0-9-]*$/
const SOURCE_TREE_PATTERN = /^[a-f0-9]{40}$/
const ENTRY_PATTERN = /^ui\/src\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.tsx?$/
const EXTENSIONS = Object.freeze(['.ts', '.tsx', '.js', '.jsx'])

const SERVER_FACTORIES = Object.freeze({
  agents: 'agentRoutes',
  approvals: 'approvalRoutes',
  companies: 'companyRoutes',
  issues: 'issueRoutes',
  projects: 'projectRoutes'
})

function closureError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function exactKeys(value, expected) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

export function validateCoreProfile(profile) {
  if (
    !exactKeys(profile, PROFILE_KEYS) ||
    profile.schemaVersion !== 1 ||
    profile.kind !== 'paperclip-core-capability-profile' ||
    profile.authority !== 'candidate-roots-only' ||
    typeof profile.sourceTree !== 'string' ||
    !SOURCE_TREE_PATTERN.test(profile.sourceTree) ||
    !Array.isArray(profile.families) ||
    profile.families.length === 0
  ) {
    throw closureError('INVALID_CORE_PROFILE', 'Core capability profile root is invalid')
  }
  const families = new Set()
  const entries = new Set()
  for (const record of profile.families) {
    if (
      !exactKeys(record, FAMILY_KEYS) ||
      typeof record.family !== 'string' ||
      !FAMILY_PATTERN.test(record.family) ||
      !(record.family in SERVER_FACTORIES) ||
      families.has(record.family) ||
      !Array.isArray(record.entries) ||
      record.entries.length === 0
    ) {
      throw closureError('INVALID_CORE_PROFILE', 'Core capability profile family is invalid')
    }
    families.add(record.family)
    for (const entry of record.entries) {
      if (typeof entry !== 'string' || !ENTRY_PATTERN.test(entry) || entries.has(entry)) {
        throw closureError('INVALID_CORE_PROFILE', 'Core capability profile entry is invalid')
      }
      entries.add(entry)
    }
  }
  return profile
}

function sourceFileKind(filePath) {
  return filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
}

function parseSource(filePath, source) {
  return ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    sourceFileKind(filePath)
  )
}

function resolveSourceFile(sourceRoot, fromFile, specifier) {
  let base
  if (specifier.startsWith('@/')) {
    base = path.join(sourceRoot, 'ui/src', specifier.slice(2))
  } else if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(fromFile), specifier)
  } else {
    return null
  }
  const withoutJsExtension = base.replace(/\.js$/, '')
  const candidates = [
    base,
    withoutJsExtension,
    ...EXTENSIONS.map((extension) => `${withoutJsExtension}${extension}`),
    ...EXTENSIONS.map((extension) => path.join(withoutJsExtension, `index${extension}`))
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  return null
}

function collectReachableUiFiles(sourceRoot, entries) {
  const uiRoot = path.join(sourceRoot, 'ui/src')
  const pending = entries.map((entry) => path.join(sourceRoot, ...entry.split('/')))
  const visited = new Set()
  while (pending.length > 0) {
    const filePath = pending.pop()
    if (visited.has(filePath)) continue
    if (!filePath.startsWith(`${uiRoot}${path.sep}`) || !fs.existsSync(filePath)) {
      throw closureError('CORE_PROFILE_ENTRY_MISSING', `Core profile entry is missing: ${filePath}`)
    }
    visited.add(filePath)
    const source = fs.readFileSync(filePath, 'utf8')
    const ast = parseSource(filePath, source)
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
        continue
      const resolved = resolveSourceFile(sourceRoot, filePath, statement.moduleSpecifier.text)
      if (resolved !== null && !visited.has(resolved)) pending.push(resolved)
    }
  }
  return [...visited].sort(compareCodePoints)
}

function expressionPlaceholder(expression) {
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text
  return null
}

function isQueryOnlyTemplateSuffix(expression) {
  if (!ts.isConditionalExpression(expression)) return false
  const branches = [expression.whenTrue, expression.whenFalse]
  return branches.every((branch) => {
    if (ts.isStringLiteral(branch) || ts.isNoSubstitutionTemplateLiteral(branch)) {
      return branch.text === '' || branch.text.startsWith('?') || branch.text.startsWith('#')
    }
    if (!ts.isTemplateExpression(branch)) return false
    return branch.head.text.startsWith('?') || branch.head.text.startsWith('#')
  })
}

function fixedPathTemplate(node, identifierPaths = new Map()) {
  if (ts.isIdentifier(node)) return identifierPaths.get(node.text) ?? null
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text.split(/[?#]/u, 1)[0]
  }
  if (!ts.isTemplateExpression(node)) return null
  let value = node.head.text
  for (const span of node.templateSpans) {
    if (value.includes('?') || value.includes('#')) return value.split(/[?#]/u, 1)[0]
    if (isQueryOnlyTemplateSuffix(span.expression)) return value
    const placeholder = expressionPlaceholder(span.expression)
    if (placeholder === null) return null
    value += `{${placeholder}}${span.literal.text}`
  }
  return value.split(/[?#]/u, 1)[0]
}

function locationRecord(ast, node) {
  const location = ast.getLineAndCharacterOfPosition(node.getStart(ast))
  return { column: location.character + 1, line: location.line + 1 }
}

function relativePosix(root, filePath) {
  return path.relative(root, filePath).split(path.sep).join('/')
}

function collectUiCallsites(sourceRoot, reachableFiles) {
  const callsites = []
  for (const filePath of reachableFiles) {
    const source = fs.readFileSync(filePath, 'utf8')
    const ast = parseSource(filePath, source)
    const file = relativePosix(sourceRoot, filePath)
    const identifierPaths = new Map()
    const collectPathIdentifiers = (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer !== undefined
      ) {
        const pathTemplate = fixedPathTemplate(node.initializer)
        if (pathTemplate !== null && pathTemplate.startsWith('/')) {
          identifierPaths.set(node.name.text, pathTemplate)
        }
      }
      ts.forEachChild(node, collectPathIdentifiers)
    }
    collectPathIdentifiers(ast)
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'api' &&
        Object.hasOwn(API_METHODS, node.expression.name.text)
      ) {
        const method = API_METHODS[node.expression.name.text]
        const firstArgument = node.arguments[0]
        const pathTemplate =
          firstArgument === undefined ? null : fixedPathTemplate(firstArgument, identifierPaths)
        const { column, line } = locationRecord(ast, node)
        callsites.push(
          Object.freeze({
            anchor: `ui:${method.toLowerCase()}:${file}:${line}:${column}`,
            column,
            file,
            line,
            method,
            pathTemplate
          })
        )
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  return callsites.sort((left, right) => compareCodePoints(left.anchor, right.anchor))
}

function factoryMounts(sourceRoot, families) {
  const appPath = path.join(sourceRoot, 'server/src/app.ts')
  const source = fs.readFileSync(appPath, 'utf8')
  const ast = parseSource(appPath, source)
  const wanted = new Map(families.map((family) => [SERVER_FACTORIES[family], family]))
  const mounts = new Map()
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'api' &&
      node.expression.name.text === 'use'
    ) {
      const first = node.arguments[0]
      const second = node.arguments[1]
      let mount = ''
      let factoryCall = first
      if (ts.isStringLiteral(first) && second !== undefined) {
        mount = first.text === '/' ? '' : first.text.replace(/\/$/, '')
        factoryCall = second
      }
      if (ts.isCallExpression(factoryCall) && ts.isIdentifier(factoryCall.expression)) {
        const family = wanted.get(factoryCall.expression.text)
        if (family !== undefined) mounts.set(family, mount)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  for (const family of families) {
    if (!mounts.has(family)) {
      throw closureError('SERVER_ROUTE_MOUNT_MISSING', `Server route mount is missing: ${family}`)
    }
  }
  return mounts
}

function joinRoutePath(mount, routePath) {
  const suffix = routePath === '/' ? '' : routePath
  const joined = `${mount}${suffix}` || '/'
  if (joined.includes('*') || joined.includes('?')) return null
  return joined.replace(/:([A-Za-z][A-Za-z0-9]*)(?:\([^)]*\))?/g, '{$1}')
}

function collectServerRoutes(sourceRoot, profile) {
  const families = profile.families.map(({ family }) => family)
  const mounts = factoryMounts(sourceRoot, families)
  const routes = []
  for (const family of families) {
    const filePath = path.join(sourceRoot, 'server/src/routes', `${family}.ts`)
    if (!fs.existsSync(filePath)) {
      throw closureError('SERVER_ROUTE_FILE_MISSING', `Server route file is missing: ${family}`)
    }
    const source = fs.readFileSync(filePath, 'utf8')
    const ast = parseSource(filePath, source)
    const file = relativePosix(sourceRoot, filePath)
    const mount = mounts.get(family)
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'router' &&
        SERVER_METHODS.has(node.expression.name.text)
      ) {
        const method = node.expression.name.text.toUpperCase()
        const firstArgument = node.arguments[0]
        const rawPath =
          firstArgument !== undefined &&
          (ts.isStringLiteral(firstArgument) || ts.isNoSubstitutionTemplateLiteral(firstArgument))
            ? firstArgument.text
            : null
        const pathTemplate = rawPath === null ? null : joinRoutePath(mount, rawPath)
        const { column, line } = locationRecord(ast, node)
        routes.push(
          Object.freeze({
            anchor: `server:${method.toLowerCase()}:${file}:${line}:${column}`,
            column,
            family,
            file,
            line,
            method,
            pathTemplate
          })
        )
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  return routes.sort((left, right) => compareCodePoints(left.anchor, right.anchor))
}

function compileMatches(uiCallsites, serverRoutes) {
  const matches = []
  const disabled = []
  const matchedServer = new Set()
  for (const callsite of uiCallsites) {
    if (callsite.pathTemplate === null) {
      disabled.push({
        anchor: callsite.anchor,
        reason: 'dynamic-ui-callsite',
        surface: 'ui-callsite'
      })
      continue
    }
    const candidates = serverRoutes.filter(
      (route) => route.method === callsite.method && route.pathTemplate === callsite.pathTemplate
    )
    if (candidates.length !== 1) {
      disabled.push({
        anchor: callsite.anchor,
        reason: candidates.length === 0 ? 'missing-server-route' : 'ambiguous-server-route',
        surface: 'ui-callsite'
      })
      continue
    }
    const route = candidates[0]
    matchedServer.add(route.anchor)
    matches.push(
      Object.freeze({
        method: callsite.method,
        pathTemplate: callsite.pathTemplate,
        serverAnchor: route.anchor,
        uiAnchor: callsite.anchor
      })
    )
  }
  for (const route of serverRoutes) {
    if (matchedServer.has(route.anchor)) continue
    disabled.push({
      anchor: route.anchor,
      reason:
        route.pathTemplate === null ? 'dynamic-server-route' : 'outside-profile-callsite-closure',
      surface: 'server-route'
    })
  }
  return {
    disabled: disabled.sort((left, right) =>
      compareCodePoints(`${left.surface}\0${left.anchor}`, `${right.surface}\0${right.anchor}`)
    ),
    matches: matches.sort((left, right) => compareCodePoints(left.uiAnchor, right.uiAnchor))
  }
}

export function buildCoreCapabilityClosure({ profile, sourceRoot } = {}) {
  validateCoreProfile(profile)
  if (typeof sourceRoot !== 'string' || !path.isAbsolute(sourceRoot)) {
    throw closureError('INVALID_ARGUMENTS', 'Core capability source root must be absolute')
  }
  const entries = profile.families.flatMap(({ entries: familyEntries }) => familyEntries)
  const reachableFiles = collectReachableUiFiles(sourceRoot, entries)
  const uiCallsites = collectUiCallsites(sourceRoot, reachableFiles)
  const serverRoutes = collectServerRoutes(sourceRoot, profile)
  const { disabled, matches } = compileMatches(uiCallsites, serverRoutes)
  return Object.freeze({
    schemaVersion: 1,
    authority: 'candidate-only',
    sourceTree: profile.sourceTree,
    profileFamilies: Object.freeze(profile.families.map(({ family }) => family)),
    reachableUiFiles: Object.freeze(
      reachableFiles.map((filePath) => relativePosix(sourceRoot, filePath))
    ),
    uiCallsites: Object.freeze(uiCallsites),
    serverRoutes: Object.freeze(serverRoutes),
    matches: Object.freeze(matches),
    disabled: Object.freeze(disabled)
  })
}

export function parseArguments(argv) {
  const expected = ['--mode=candidate']
  if (argv.length !== expected.length || argv[0] !== expected[0]) {
    throw closureError('INVALID_ARGUMENTS', 'Use --mode=candidate')
  }
  return Object.freeze({ mode: 'candidate' })
}

function verifiedBytes(filePath, expectedDigest, code) {
  const bytes = fs.readFileSync(filePath)
  if (createHash('sha256').update(bytes).digest('hex') !== expectedDigest) {
    throw closureError(code, `Locked input changed: ${path.basename(filePath)}`)
  }
  return bytes
}

function replayCandidate(repositoryRoot) {
  const sourceLock = loadSourceLock(path.join(repositoryRoot, ACTIVE_SOURCE_LOCK_PATH))
  const { embedded } = createRuntimeSourceProfiles({
    repositoryRoot,
    sourceLock,
    sourceLockPath: ACTIVE_SOURCE_LOCK_PATH
  })
  const manifest = JSON.parse(
    verifiedBytes(
      path.join(repositoryRoot, sourceLock.coreAuthority.path),
      sourceLock.coreAuthority.sha256,
      'CORE_AUTHORITY_EVIDENCE_MISMATCH'
    )
  )
  const lockedProfile = manifest.artifacts.find(({ kind }) => kind === 'profile')
  const profile = JSON.parse(
    verifiedBytes(
      path.join(repositoryRoot, 'config/paperclip-core-profile.json'),
      lockedProfile?.sha256,
      'CORE_PROFILE_MISMATCH'
    )
  )
  if (profile.sourceTree !== sourceLock.source.tree) {
    throw closureError('CORE_PROFILE_MISMATCH', 'Core profile does not match the locked tree')
  }

  const tempRoot = fs.realpathSync(os.tmpdir())
  const pristineRoot = fs.realpathSync(embedded.sourceRoot)
  if (tempRoot === pristineRoot || tempRoot.startsWith(pristineRoot + path.sep)) {
    throw closureError('INVALID_ARGUMENTS', 'Temporary directory must be outside the pristine tree')
  }
  const sourceRoot = fs.mkdtempSync(path.join(tempRoot, 'paperclip-core-candidate-'))
  try {
    fs.cpSync(pristineRoot, sourceRoot, {
      ...buildOfflineReplayCopyOptions(),
      filter: (source) =>
        !/^(?:\.env(?:\..*)?|secrets|.*\.(?:pem|key))$/u.test(path.basename(source))
    })
    for (const patch of embedded.patchRecords) {
      const input = verifiedBytes(
        path.join(repositoryRoot, patch.file),
        patch.sha256,
        'PATCH_DIGEST_MISMATCH'
      )
      const child = spawnSync('git', ['apply', '--whitespace=nowarn', '-'], {
        cwd: sourceRoot,
        env: {
          PATH: process.env.PATH,
          GIT_CEILING_DIRECTORIES: tempRoot,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: os.devNull
        },
        input,
        shell: false
      })
      if (child.error || child.status !== 0) {
        throw closureError('PATCH_APPLY_FAILED', `Cannot replay ${patch.file}`)
      }
    }
    return buildCoreCapabilityClosure({ profile, sourceRoot })
  } finally {
    fs.rmSync(sourceRoot, { force: true, recursive: true })
  }
}

function main() {
  parseArguments(process.argv.slice(2))
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const report = replayCandidate(repositoryRoot)
  process.stdout.write(`${JSON.stringify(report)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'CORE_CAPABILITY_CLOSURE_FAILED',
        message: error instanceof Error ? error.message : String(error)
      })}\n`
    )
    process.exitCode = 1
  }
}
