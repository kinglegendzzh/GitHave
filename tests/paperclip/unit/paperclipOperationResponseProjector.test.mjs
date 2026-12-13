import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PROJECTED_OPERATION_IDS,
  PaperclipOperationResponseProjectorError,
  createProjectedPaperclipRequest,
  projectPaperclipOperationResponse
} from '../../../src/main/paperclip/PaperclipOperationResponseProjector.js'

const cases = [
  [
    'paperclip.embedded.companies.list.v2',
    [{ id: 'company-a', issuePrefix: 'GH', name: 'GitHave', status: 'active' }],
    [{ id: 'company-a', issuePrefix: 'GH', name: 'GitHave', status: 'active' }]
  ],
  [
    'paperclip.embedded.projects.list.v2',
    [
      {
        companyId: 'company-a',
        id: 'project-a',
        name: 'GitHave',
        status: 'active',
        urlKey: 'githave'
      }
    ],
    [
      {
        companyId: 'company-a',
        id: 'project-a',
        name: 'GitHave',
        status: 'active',
        urlKey: 'githave'
      }
    ]
  ],
  [
    'paperclip.embedded.projects.get.v2',
    {
      companyId: 'company-a',
      id: 'project-a',
      name: 'GitHave',
      status: 'active',
      urlKey: 'githave'
    },
    {
      companyId: 'company-a',
      id: 'project-a',
      name: 'GitHave',
      status: 'active',
      urlKey: 'githave'
    }
  ],
  [
    'paperclip.embedded.projects.update.v2',
    {
      companyId: 'company-a',
      description: 'Updated project',
      id: 'project-a',
      name: 'GitHave',
      status: 'active',
      urlKey: 'githave'
    },
    {
      companyId: 'company-a',
      description: 'Updated project',
      id: 'project-a',
      name: 'GitHave',
      status: 'active',
      urlKey: 'githave'
    }
  ],
  [
    'paperclip.embedded.issues.list.v2',
    [{ companyId: 'company-a', id: 'issue-a', priority: 'high', status: 'backlog', title: 'Task' }],
    [{ companyId: 'company-a', id: 'issue-a', priority: 'high', status: 'backlog', title: 'Task' }]
  ],
  [
    'paperclip.embedded.issues.get.v2',
    { companyId: 'company-a', id: 'issue-a', priority: 'high', status: 'backlog', title: 'Task' },
    { companyId: 'company-a', id: 'issue-a', priority: 'high', status: 'backlog', title: 'Task' }
  ],
  [
    'paperclip.embedded.issues.create.v2',
    {
      companyId: 'company-a',
      id: 'issue-a',
      priority: 'medium',
      status: 'backlog',
      title: 'Created'
    },
    {
      companyId: 'company-a',
      id: 'issue-a',
      priority: 'medium',
      status: 'backlog',
      title: 'Created'
    }
  ],
  [
    'paperclip.embedded.issues.update.v2',
    {
      companyId: 'company-a',
      id: 'issue-a',
      priority: 'high',
      status: 'in_progress',
      title: 'Updated task'
    },
    {
      companyId: 'company-a',
      id: 'issue-a',
      priority: 'high',
      status: 'in_progress',
      title: 'Updated task'
    }
  ],
  [
    'paperclip.embedded.issues.comments.list.v2',
    [
      {
        authorType: 'user',
        body: 'Ship it',
        companyId: 'company-a',
        createdAt: '2026-08-23',
        id: 'comment-a',
        issueId: 'issue-a',
        updatedAt: '2026-08-23'
      }
    ],
    [
      {
        authorType: 'user',
        body: 'Ship it',
        companyId: 'company-a',
        createdAt: '2026-08-23',
        id: 'comment-a',
        issueId: 'issue-a',
        updatedAt: '2026-08-23'
      }
    ]
  ],
  [
    'paperclip.embedded.issues.comments.add.v2',
    {
      authorType: 'user',
      body: 'Added',
      companyId: 'company-a',
      createdAt: '2026-08-23',
      id: 'comment-b',
      issueId: 'issue-a',
      updatedAt: '2026-08-23'
    },
    {
      authorType: 'user',
      body: 'Added',
      companyId: 'company-a',
      createdAt: '2026-08-23',
      id: 'comment-b',
      issueId: 'issue-a',
      updatedAt: '2026-08-23'
    }
  ],
  [
    'paperclip.embedded.agents.list.v2',
    [
      {
        companyId: 'company-a',
        id: 'agent-a',
        name: 'Builder',
        role: 'engineer',
        status: 'active',
        urlKey: 'builder'
      }
    ],
    [
      {
        companyId: 'company-a',
        id: 'agent-a',
        name: 'Builder',
        role: 'engineer',
        status: 'active',
        urlKey: 'builder'
      }
    ]
  ],
  [
    'paperclip.embedded.agents.get.v2',
    {
      companyId: 'company-a',
      id: 'agent-a',
      name: 'Builder',
      role: 'engineer',
      status: 'active',
      urlKey: 'builder'
    },
    {
      companyId: 'company-a',
      id: 'agent-a',
      name: 'Builder',
      role: 'engineer',
      status: 'active',
      urlKey: 'builder'
    }
  ],
  ...[
    'paperclip.embedded.agents.create.v2',
    'paperclip.embedded.agents.update.v2',
    'paperclip.embedded.agents.pause.v2',
    'paperclip.embedded.agents.resume.v2'
  ].map((operationId) => [
    operationId,
    {
      adapterType: 'codex_local',
      companyId: 'company-a',
      id: 'agent-a',
      name: 'Builder',
      role: 'engineer',
      status: 'active',
      urlKey: 'builder'
    },
    {
      adapterType: 'codex_local',
      companyId: 'company-a',
      id: 'agent-a',
      name: 'Builder',
      role: 'engineer',
      status: 'active',
      urlKey: 'builder'
    }
  ]),
  [
    'paperclip.embedded.agents.wakeup.v2',
    { id: 'run-a', status: 'running' },
    { status: 'running' }
  ],
  [
    'paperclip.embedded.approvals.list.v2',
    [{ companyId: 'company-a', id: 'approval-a', status: 'pending', type: 'task' }],
    [{ companyId: 'company-a', id: 'approval-a', status: 'pending', type: 'task' }]
  ],
  [
    'paperclip.embedded.approvals.get.v2',
    { companyId: 'company-a', id: 'approval-a', status: 'pending', type: 'task' },
    { companyId: 'company-a', id: 'approval-a', status: 'pending', type: 'task' }
  ],
  [
    'paperclip.embedded.approvals.approve.v2',
    { companyId: 'company-a', id: 'approval-a', status: 'approved', type: 'task' },
    { companyId: 'company-a', id: 'approval-a', status: 'approved', type: 'task' }
  ],
  [
    'paperclip.embedded.approvals.reject.v2',
    { companyId: 'company-a', id: 'approval-a', status: 'rejected', type: 'task' },
    { companyId: 'company-a', id: 'approval-a', status: 'rejected', type: 'task' }
  ]
]

test('projects every locked non-stream operation into its closed public response', () => {
  assert.deepEqual(
    PROJECTED_OPERATION_IDS,
    cases.map(([operationId]) => operationId)
  )
  for (const [operationId, raw, expected] of cases) {
    const projected = projectPaperclipOperationResponse(operationId, raw)
    assert.deepEqual(projected, expected)
    assert.equal(Object.isFrozen(projected), true)
    if (Array.isArray(projected)) {
      assert.equal(
        projected.every((item) => Object.isFrozen(item)),
        true
      )
    }
  }
})

test('fails closed for unknown operations and malformed upstream records', () => {
  for (const [operationId, raw] of [
    ['paperclip.embedded.unknown.v2', []],
    ['paperclip.embedded.companies.list.v2', [{ id: 'company-a', name: '' }]],
    ['paperclip.embedded.issues.update.v2', { id: '', title: 'Invalid' }]
  ]) {
    assert.throws(
      () => projectPaperclipOperationResponse(operationId, raw),
      (error) =>
        error instanceof PaperclipOperationResponseProjectorError &&
        ['UNKNOWN_OPERATION', 'INVALID_OPERATION_RESPONSE'].includes(error.code)
    )
  }
})

test('projects one cancellable managed request without changing its lifetime', async () => {
  const cancellations = []
  const request = createProjectedPaperclipRequest(() => ({
    cancel(reason) {
      cancellations.push(reason)
    },
    response: Promise.resolve([
      { id: 'company-a', issuePrefix: 'GH', name: 'GitHave', status: 'active' }
    ])
  }))
  const handle = request({ operationId: 'paperclip.embedded.companies.list.v2' })
  assert.deepEqual(Object.keys(handle).sort(), ['cancel', 'response'])
  assert.deepEqual(await handle.response, [
    { id: 'company-a', issuePrefix: 'GH', name: 'GitHave', status: 'active' }
  ])
  const reason = new Error('closed')
  handle.cancel(reason)
  assert.deepEqual(cancellations, [reason])
})
