const CORE_BUDGET = {
  maxRequestBytes: 1048576,
  maxResponseBytes: 16777216,
  timeoutMs: 120000
}

const ISSUE_RESPONSE_ALLOWLIST = [
  'assigneeAgentId',
  'assigneeUserId',
  'companyId',
  'createdAt',
  'description',
  'id',
  'identifier',
  'priority',
  'projectId',
  'status',
  'title',
  'updatedAt',
  'workMode'
]

const COMMENT_RESPONSE_ALLOWLIST = [
  'authorAgentId',
  'authorType',
  'authorUserId',
  'body',
  'companyId',
  'createdAt',
  'id',
  'issueId',
  'updatedAt'
]

const PROJECT_RESPONSE_ALLOWLIST = [
  'archivedAt',
  'color',
  'companyId',
  'createdAt',
  'description',
  'icon',
  'id',
  'leadAgentId',
  'name',
  'pauseReason',
  'pausedAt',
  'status',
  'targetDate',
  'updatedAt',
  'urlKey'
]

const PROJECT_MUTATION_RESPONSE_ALLOWLIST = [
  'companyId',
  'description',
  'id',
  'name',
  'status',
  'urlKey'
]

const AGENT_RESPONSE_ALLOWLIST = [
  'adapterType',
  'capabilities',
  'companyId',
  'createdAt',
  'errorReason',
  'icon',
  'id',
  'lastHeartbeatAt',
  'name',
  'pauseReason',
  'pausedAt',
  'reportsTo',
  'role',
  'status',
  'title',
  'updatedAt',
  'urlKey'
]

const AGENT_MUTATION_RESPONSE_ALLOWLIST = [
  'adapterType',
  'capabilities',
  'companyId',
  'id',
  'name',
  'role',
  'status',
  'title',
  'urlKey'
]

const APPROVAL_RESPONSE_ALLOWLIST = [
  'companyId',
  'createdAt',
  'decidedAt',
  'decidedByUserId',
  'decisionNote',
  'id',
  'requestedByAgentId',
  'requestedByUserId',
  'status',
  'type',
  'updatedAt'
]

const CORE_OPERATION_DEFINITIONS = deepFreeze([
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: [],
    method: 'GET',
    operationId: 'paperclip.embedded.companies.list.v2',
    pathTemplate: '/companies',
    profileFamily: 'companies',
    requestRequired: [],
    requestSchemaId: 'paperclip.embedded.companies.list.v2.request.v2',
    responseAllowlist: ['id', 'issuePrefix', 'name', 'status'],
    responseSchemaId: 'paperclip.embedded.companies.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/companies.ts:264:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/companies.ts:67:15']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'GET',
    operationId: 'paperclip.embedded.projects.list.v2',
    pathTemplate: '/companies/{companyId}/projects',
    profileFamily: 'projects',
    queryAllowlist: ['includeArchived'],
    requestRequired: ['companyId'],
    requestSchemaId: 'paperclip.embedded.projects.list.v2.request.v2',
    responseAllowlist: PROJECT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.projects.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/projects.ts:129:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/projects.ts:25:12']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'GET',
    operationId: 'paperclip.embedded.projects.get.v2',
    pathTemplate: '/projects/{id}',
    profileFamily: 'projects',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.projects.get.v2.request.v2',
    responseAllowlist: PROJECT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.projects.get.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/projects.ts:137:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/projects.ts:30:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['description', 'name', 'status'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'PATCH',
    operationId: 'paperclip.embedded.projects.update.v2',
    pathTemplate: '/projects/{id}',
    profileFamily: 'projects',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.projects.update.v2.request.v2',
    responseAllowlist: PROJECT_MUTATION_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.projects.update.v2.response.v2',
    serverAnchor: 'server:patch:server/src/routes/projects.ts:221:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:patch:ui/src/api/projects.ts:36:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'GET',
    operationId: 'paperclip.embedded.issues.list.v2',
    pathTemplate: '/companies/{companyId}/issues',
    profileFamily: 'issues',
    queryAllowlist: [
      'includeRoutineExecutions',
      'limit',
      'offset',
      'participantAgentId',
      'projectId',
      'sortDir',
      'sortField',
      'view',
      'workspaceId'
    ],
    requestRequired: ['companyId'],
    requestSchemaId: 'paperclip.embedded.issues.list.v2.request.v2',
    responseAllowlist: ISSUE_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/issues.ts:5272:3',
    sideEffect: 'read_only',
    uiAnchors: [
      'ui:get:ui/src/api/issues.ts:118:22',
      'ui:get:ui/src/api/issues.ts:118:56',
      'ui:get:ui/src/api/issues.ts:124:22',
      'ui:get:ui/src/api/issues.ts:124:63'
    ]
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'GET',
    operationId: 'paperclip.embedded.issues.get.v2',
    pathTemplate: '/issues/{id}',
    profileFamily: 'issues',
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.issues.get.v2.request.v2',
    responseAllowlist: ISSUE_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.get.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/issues.ts:5979:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/issues.ts:153:7', 'ui:get:ui/src/api/issues.ts:154:7']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [
      'assigneeAgentId',
      'assigneeUserId',
      'description',
      'goalId',
      'parentId',
      'priority',
      'projectId',
      'projectWorkspaceId',
      'status',
      'title',
      'workMode'
    ],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'POST',
    operationId: 'paperclip.embedded.issues.create.v2',
    pathTemplate: '/companies/{companyId}/issues',
    profileFamily: 'issues',
    requestRequired: ['companyId', 'title'],
    requestSchemaId: 'paperclip.embedded.issues.create.v2.request.v2',
    responseAllowlist: ISSUE_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.create.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/issues.ts:7609:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/issues.ts:166:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [
      'assigneeAgentId',
      'assigneeUserId',
      'description',
      'goalId',
      'priority',
      'projectId',
      'projectWorkspaceId',
      'status',
      'title',
      'workMode'
    ],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'PATCH',
    operationId: 'paperclip.embedded.issues.update.v2',
    pathTemplate: '/issues/{id}',
    profileFamily: 'issues',
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.issues.update.v2.request.v2',
    responseAllowlist: ISSUE_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.update.v2.response.v2',
    serverAnchor: 'server:patch:server/src/routes/issues.ts:8421:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:patch:ui/src/api/issues.ts:168:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'GET',
    operationId: 'paperclip.embedded.issues.comments.list.v2',
    pathTemplate: '/issues/{id}/comments',
    profileFamily: 'issues',
    queryAllowlist: ['after', 'limit', 'order'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.issues.comments.list.v2.request.v2',
    responseAllowlist: COMMENT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.comments.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/issues.ts:10118:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/issues.ts:238:12']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['body', 'interrupt', 'reopen'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.issues.comments.add.v2',
    pathTemplate: '/issues/{id}/comments',
    profileFamily: 'issues',
    requestRequired: ['body', 'id'],
    requestSchemaId: 'paperclip.embedded.issues.comments.add.v2.request.v2',
    responseAllowlist: COMMENT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.issues.comments.add.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/issues.ts:10973:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/issues.ts:295:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'GET',
    operationId: 'paperclip.embedded.agents.list.v2',
    pathTemplate: '/companies/{companyId}/agents',
    profileFamily: 'agents',
    requestRequired: ['companyId'],
    requestSchemaId: 'paperclip.embedded.agents.list.v2.request.v2',
    responseAllowlist: AGENT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/agents.ts:2171:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/agents.ts:101:32', 'ui:get:ui/src/api/agents.ts:125:28']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'GET',
    operationId: 'paperclip.embedded.agents.get.v2',
    pathTemplate: '/agents/{id}',
    profileFamily: 'agents',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.agents.get.v2.request.v2',
    responseAllowlist: AGENT_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.get.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/agents.ts:2393:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/agents.ts:107:20', 'ui:get:ui/src/api/agents.ts:130:14']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [
      'adapterConfig',
      'adapterType',
      'budgetMonthlyCents',
      'capabilities',
      'name',
      'role',
      'runtimeConfig',
      'title'
    ],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'POST',
    operationId: 'paperclip.embedded.agents.create.v2',
    pathTemplate: '/companies/{companyId}/agents',
    profileFamily: 'agents',
    requestRequired: ['adapterType', 'companyId', 'name'],
    requestSchemaId: 'paperclip.embedded.agents.create.v2.request.v2',
    responseAllowlist: AGENT_MUTATION_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.create.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/agents.ts:2749:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/agents.ts:144:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['capabilities', 'name', 'title'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'PATCH',
    operationId: 'paperclip.embedded.agents.update.v2',
    pathTemplate: '/agents/{id}',
    profileFamily: 'agents',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.agents.update.v2.request.v2',
    responseAllowlist: AGENT_MUTATION_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.update.v2.response.v2',
    serverAnchor: 'server:patch:server/src/routes/agents.ts:3158:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:patch:ui/src/api/agents.ts:148:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.agents.pause.v2',
    pathTemplate: '/agents/{id}/pause',
    profileFamily: 'agents',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.agents.pause.v2.request.v2',
    responseAllowlist: AGENT_MUTATION_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.pause.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/agents.ts:3312:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/agents.ts:180:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.agents.resume.v2',
    pathTemplate: '/agents/{id}/resume',
    profileFamily: 'agents',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.agents.resume.v2.request.v2',
    responseAllowlist: AGENT_MUTATION_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.agents.resume.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/agents.ts:3338:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/agents.ts:185:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['reason', 'source', 'triggerDetail'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.agents.wakeup.v2',
    pathTemplate: '/agents/{id}/wakeup',
    profileFamily: 'agents',
    queryAllowlist: ['companyId'],
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.agents.wakeup.v2.request.v2',
    responseAllowlist: ['status'],
    responseSchemaId: 'paperclip.embedded.agents.wakeup.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/agents.ts:3697:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/agents.ts:253:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['companyId'],
    method: 'GET',
    operationId: 'paperclip.embedded.approvals.list.v2',
    pathTemplate: '/companies/{companyId}/approvals',
    profileFamily: 'approvals',
    queryAllowlist: ['status'],
    requestRequired: ['companyId'],
    requestSchemaId: 'paperclip.embedded.approvals.list.v2.request.v2',
    responseAllowlist: APPROVAL_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.approvals.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/approvals.ts:207:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/approvals.ts:6:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: [],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'GET',
    operationId: 'paperclip.embedded.approvals.get.v2',
    pathTemplate: '/approvals/{id}',
    profileFamily: 'approvals',
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.approvals.get.v2.request.v2',
    responseAllowlist: APPROVAL_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.approvals.get.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/approvals.ts:216:3',
    sideEffect: 'read_only',
    uiAnchors: ['ui:get:ui/src/api/approvals.ts:11:24']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['decisionNote'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.approvals.approve.v2',
    pathTemplate: '/approvals/{id}/approve',
    profileFamily: 'approvals',
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.approvals.approve.v2.request.v2',
    responseAllowlist: APPROVAL_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.approvals.approve.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/approvals.ts:288:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/approvals.ts:13:5']
  },
  {
    actorScopes: ['board'],
    bodyAllowlist: ['decisionNote'],
    budget: CORE_BUDGET,
    capabilityMethod: 'transport.request',
    idBindings: ['id'],
    method: 'POST',
    operationId: 'paperclip.embedded.approvals.reject.v2',
    pathTemplate: '/approvals/{id}/reject',
    profileFamily: 'approvals',
    requestRequired: ['id'],
    requestSchemaId: 'paperclip.embedded.approvals.reject.v2.request.v2',
    responseAllowlist: APPROVAL_RESPONSE_ALLOWLIST,
    responseSchemaId: 'paperclip.embedded.approvals.reject.v2.response.v2',
    serverAnchor: 'server:post:server/src/routes/approvals.ts:404:3',
    sideEffect: 'mutating',
    uiAnchors: ['ui:post:ui/src/api/approvals.ts:15:5']
  }
])

export { CORE_OPERATION_DEFINITIONS }

export class PaperclipCoreOperationRegistryError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipCoreOperationRegistryError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipCoreOperationRegistryError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function sameArray(left, right) {
  return (
    Array.isArray(left) &&
    left.length === right.length &&
    left.every((entry, index) => entry === right[index])
  )
}

function sameObject(left, right) {
  if (!isPlainObject(left) || !isPlainObject(right)) return false
  const leftKeys = Object.keys(left).sort()
  const rightKeys = Object.keys(right).sort()
  return sameArray(leftKeys, rightKeys) && leftKeys.every((key) => left[key] === right[key])
}

function schemaProperties(schema) {
  if (!isPlainObject(schema)) return null
  if (schema.type === 'array') return schema.items?.properties
  return schema.properties
}

function validateDefinition(definition, catalog, schemas) {
  const operation = catalog.operations.find(
    ({ operationId }) => operationId === definition.operationId
  )
  if (
    !operation ||
    operation.capabilityMethod !== definition.capabilityMethod ||
    !sameObject(operation.mainTarget, {
      method: definition.method,
      pathTemplate: definition.pathTemplate
    }) ||
    !sameArray(operation.idBindings, definition.idBindings) ||
    !sameArray(operation.actorScopes, definition.actorScopes) ||
    operation.sideEffect !== definition.sideEffect ||
    operation.requestSchemaId !== definition.requestSchemaId ||
    operation.responseSchemaId !== definition.responseSchemaId ||
    !sameObject(
      {
        maxRequestBytes: operation.maxRequestBytes,
        maxResponseBytes: operation.maxResponseBytes,
        timeoutMs: operation.timeoutMs
      },
      definition.budget
    )
  ) {
    fail('CORE_OPERATION_AUTHORITY_MISMATCH', 'Core operation catalog binding is invalid')
  }

  const requestSchema = schemas.definitions[definition.requestSchemaId]
  const requestFields = [
    ...definition.idBindings,
    ...definition.bodyAllowlist,
    ...(definition.queryAllowlist ?? [])
  ].sort()
  if (
    !isPlainObject(requestSchema) ||
    requestSchema.additionalProperties !== false ||
    !sameArray(Object.keys(requestSchema.properties ?? {}).sort(), requestFields) ||
    !sameArray([...(requestSchema.required ?? [])].sort(), [...definition.requestRequired].sort())
  ) {
    fail('CORE_OPERATION_SCHEMA_MISMATCH', 'Core operation request schema is not closed')
  }

  const responseSchema = schemas.definitions[definition.responseSchemaId]
  const responseFields = schemaProperties(responseSchema)
  if (
    !isPlainObject(responseFields) ||
    !sameArray(Object.keys(responseFields).sort(), [...definition.responseAllowlist].sort())
  ) {
    fail('CORE_OPERATION_SCHEMA_MISMATCH', 'Core operation response schema is not closed')
  }
}

export function createPaperclipCoreOperationRegistry({ catalog, schemas } = {}) {
  if (
    !isPlainObject(catalog) ||
    !Array.isArray(catalog.operations) ||
    !isPlainObject(schemas) ||
    !isPlainObject(schemas.definitions)
  ) {
    fail('CORE_OPERATION_AUTHORITY_MISMATCH', 'Core operation authority inputs are invalid')
  }
  const byId = new Map()
  for (const definition of CORE_OPERATION_DEFINITIONS) {
    if (byId.has(definition.operationId)) {
      fail('CORE_OPERATION_AUTHORITY_MISMATCH', 'Core operation IDs must be unique')
    }
    validateDefinition(definition, catalog, schemas)
    byId.set(definition.operationId, definition)
  }
  const operationIds = Object.freeze(
    CORE_OPERATION_DEFINITIONS.map(({ operationId }) => operationId)
  )
  return Object.freeze({
    definitions: CORE_OPERATION_DEFINITIONS,
    operationIds,
    get(operationId) {
      return byId.get(operationId) ?? null
    },
    requireOperation(operationId) {
      const definition = byId.get(operationId)
      if (definition === undefined) {
        fail('UNKNOWN_CORE_OPERATION', 'Operation is outside the frozen Core authority')
      }
      return definition
    }
  })
}
