export const PROJECTED_OPERATION_IDS = Object.freeze([
  'paperclip.embedded.companies.list.v2',
  'paperclip.embedded.projects.list.v2',
  'paperclip.embedded.projects.get.v2',
  'paperclip.embedded.projects.update.v2',
  'paperclip.embedded.issues.list.v2',
  'paperclip.embedded.issues.get.v2',
  'paperclip.embedded.issues.create.v2',
  'paperclip.embedded.issues.update.v2',
  'paperclip.embedded.issues.comments.list.v2',
  'paperclip.embedded.issues.comments.add.v2',
  'paperclip.embedded.agents.list.v2',
  'paperclip.embedded.agents.get.v2',
  'paperclip.embedded.agents.create.v2',
  'paperclip.embedded.agents.update.v2',
  'paperclip.embedded.agents.pause.v2',
  'paperclip.embedded.agents.resume.v2',
  'paperclip.embedded.agents.wakeup.v2',
  'paperclip.embedded.approvals.list.v2',
  'paperclip.embedded.approvals.get.v2',
  'paperclip.embedded.approvals.approve.v2',
  'paperclip.embedded.approvals.reject.v2'
])

const ISSUE_STRING_FIELDS = Object.freeze({
  assigneeAgentId: [1, 256],
  assigneeUserId: [1, 256],
  companyId: [1, 256],
  createdAt: [1, 128],
  description: [0, 65536],
  id: [1, 256],
  identifier: [1, 256],
  priority: [1, 64],
  projectId: [1, 256],
  status: [1, 64],
  title: [1, 8192],
  updatedAt: [1, 128],
  workMode: [1, 64]
})

const COMMENT_STRING_FIELDS = Object.freeze({
  authorAgentId: [1, 256],
  authorType: [1, 64],
  authorUserId: [1, 256],
  body: [0, 1048576],
  companyId: [1, 256],
  createdAt: [1, 128],
  id: [1, 256],
  issueId: [1, 256],
  updatedAt: [1, 128]
})

const PROJECT_STRING_FIELDS = Object.freeze({
  archivedAt: [1, 128],
  color: [0, 128],
  companyId: [1, 256],
  createdAt: [1, 128],
  description: [0, 65536],
  icon: [0, 512],
  id: [1, 256],
  leadAgentId: [1, 256],
  name: [1, 4096],
  pauseReason: [0, 8192],
  pausedAt: [1, 128],
  status: [1, 64],
  targetDate: [1, 128],
  updatedAt: [1, 128],
  urlKey: [1, 256]
})

const AGENT_STRING_FIELDS = Object.freeze({
  adapterType: [1, 128],
  capabilities: [0, 65536],
  companyId: [1, 256],
  createdAt: [1, 128],
  errorReason: [0, 8192],
  icon: [0, 512],
  id: [1, 256],
  lastHeartbeatAt: [1, 128],
  name: [1, 4096],
  pauseReason: [0, 8192],
  pausedAt: [1, 128],
  reportsTo: [1, 256],
  role: [1, 256],
  status: [1, 64],
  title: [0, 4096],
  updatedAt: [1, 128],
  urlKey: [1, 256]
})

const APPROVAL_STRING_FIELDS = Object.freeze({
  companyId: [1, 256],
  createdAt: [1, 128],
  decidedAt: [1, 128],
  decidedByUserId: [1, 256],
  decisionNote: [0, 65536],
  id: [1, 256],
  requestedByAgentId: [1, 256],
  requestedByUserId: [1, 256],
  status: [1, 64],
  type: [1, 256],
  updatedAt: [1, 128]
})

export class PaperclipOperationResponseProjectorError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipOperationResponseProjectorError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipOperationResponseProjectorError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function opaqueId(value) {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 256 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
  ) {
    fail('INVALID_OPERATION_RESPONSE', 'Upstream operation ID is invalid')
  }
  return value
}

function boundedString(value, minLength, maxLength, field) {
  if (typeof value !== 'string' || value.length < minLength || value.length > maxLength) {
    fail('INVALID_OPERATION_RESPONSE', `Upstream operation ${field} is invalid`)
  }
  return value
}

function list(value, project) {
  if (!Array.isArray(value) || value.length > 10000) {
    fail('INVALID_OPERATION_RESPONSE', 'Upstream operation list is invalid')
  }
  return Object.freeze(value.map((item) => Object.freeze(project(item))))
}

function selectedStringRecord(value, fields, requiredFields) {
  if (!isPlainObject(value)) {
    fail('INVALID_OPERATION_RESPONSE', 'Upstream operation record is invalid')
  }
  const projected = {}
  for (const [field, [minLength, maxLength]] of Object.entries(fields)) {
    const fieldValue = value[field]
    if (fieldValue === null || fieldValue === undefined) {
      if (requiredFields.includes(field)) {
        fail('INVALID_OPERATION_RESPONSE', `Upstream operation ${field} is required`)
      }
      continue
    }
    projected[field] = boundedString(fieldValue, minLength, maxLength, field)
  }
  return projected
}

function companyRecord(value) {
  if (!isPlainObject(value)) {
    fail('INVALID_OPERATION_RESPONSE', 'Upstream company record is invalid')
  }
  return {
    id: opaqueId(value.id),
    issuePrefix: boundedString(value.issuePrefix, 1, 32, 'issuePrefix'),
    name: boundedString(value.name, 1, 4096, 'name'),
    status: boundedString(value.status, 1, 64, 'status')
  }
}

function issueRecord(value) {
  return selectedStringRecord(value, ISSUE_STRING_FIELDS, [
    'companyId',
    'id',
    'priority',
    'status',
    'title'
  ])
}

function commentRecord(value) {
  return selectedStringRecord(value, COMMENT_STRING_FIELDS, [
    'authorType',
    'body',
    'companyId',
    'createdAt',
    'id',
    'issueId',
    'updatedAt'
  ])
}

function projectRecord(value) {
  return selectedStringRecord(value, PROJECT_STRING_FIELDS, [
    'companyId',
    'id',
    'name',
    'status',
    'urlKey'
  ])
}

function agentRecord(value) {
  return selectedStringRecord(value, AGENT_STRING_FIELDS, [
    'companyId',
    'id',
    'name',
    'role',
    'status',
    'urlKey'
  ])
}

function agentWakeupRecord(value) {
  if (!isPlainObject(value)) {
    fail('INVALID_OPERATION_RESPONSE', 'Upstream agent wakeup response is invalid')
  }
  return {
    status: boundedString(value.status, 1, 64, 'status')
  }
}

function approvalRecord(value) {
  return selectedStringRecord(value, APPROVAL_STRING_FIELDS, ['companyId', 'id', 'status', 'type'])
}

export function projectPaperclipOperationResponse(operationId, value) {
  switch (operationId) {
    case 'paperclip.embedded.companies.list.v2':
      return list(value, (item) => companyRecord(item))
    case 'paperclip.embedded.projects.list.v2':
      return list(value, (item) => projectRecord(item))
    case 'paperclip.embedded.projects.get.v2':
    case 'paperclip.embedded.projects.update.v2':
      return Object.freeze(projectRecord(value))
    case 'paperclip.embedded.agents.list.v2':
      return list(value, (item) => agentRecord(item))
    case 'paperclip.embedded.agents.get.v2':
    case 'paperclip.embedded.agents.create.v2':
    case 'paperclip.embedded.agents.update.v2':
    case 'paperclip.embedded.agents.pause.v2':
    case 'paperclip.embedded.agents.resume.v2':
      return Object.freeze(agentRecord(value))
    case 'paperclip.embedded.agents.wakeup.v2':
      return Object.freeze(agentWakeupRecord(value))
    case 'paperclip.embedded.approvals.list.v2':
      return list(value, (item) => approvalRecord(item))
    case 'paperclip.embedded.approvals.get.v2':
    case 'paperclip.embedded.approvals.approve.v2':
    case 'paperclip.embedded.approvals.reject.v2':
      return Object.freeze(approvalRecord(value))
    case 'paperclip.embedded.issues.list.v2':
      return list(value, (item) => issueRecord(item))
    case 'paperclip.embedded.issues.get.v2':
    case 'paperclip.embedded.issues.create.v2':
    case 'paperclip.embedded.issues.update.v2':
      return Object.freeze(issueRecord(value))
    case 'paperclip.embedded.issues.comments.list.v2':
      return list(value, (item) => commentRecord(item))
    case 'paperclip.embedded.issues.comments.add.v2':
      return Object.freeze(commentRecord(value))
    default:
      fail('UNKNOWN_OPERATION', 'Operation response projection is not defined')
  }
}

export function createProjectedPaperclipRequest(requestUpstream, operationRegistry = null) {
  if (typeof requestUpstream !== 'function') {
    fail('INVALID_OPERATION_RESPONSE', 'Managed request driver is invalid')
  }
  if (
    operationRegistry !== null &&
    (typeof operationRegistry !== 'object' ||
      operationRegistry === null ||
      typeof operationRegistry.requireOperation !== 'function')
  ) {
    fail('INVALID_OPERATION_RESPONSE', 'Core operation registry is invalid')
  }
  return function projectedPaperclipRequest(descriptor) {
    if (!isPlainObject(descriptor) || typeof descriptor.operationId !== 'string') {
      fail('INVALID_OPERATION_RESPONSE', 'Managed request descriptor is invalid')
    }
    if (operationRegistry === null) {
      if (!PROJECTED_OPERATION_IDS.includes(descriptor.operationId)) {
        fail('UNKNOWN_OPERATION', 'Operation response projection is not defined')
      }
    } else {
      operationRegistry.requireOperation(descriptor.operationId)
    }
    const handle = requestUpstream(descriptor)
    if (
      !isPlainObject(handle) ||
      typeof handle.cancel !== 'function' ||
      handle.response === null ||
      (typeof handle.response !== 'object' && typeof handle.response !== 'function') ||
      typeof handle.response.then !== 'function'
    ) {
      fail('INVALID_OPERATION_RESPONSE', 'Managed request handle is invalid')
    }
    return Object.freeze({
      cancel: handle.cancel.bind(handle),
      response: Promise.resolve(handle.response).then((value) =>
        projectPaperclipOperationResponse(descriptor.operationId, value)
      )
    })
  }
}
