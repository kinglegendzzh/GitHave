import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateSourceLock } from "../../scripts/paperclip/verify-source-lock.mjs";
import { archiveRoot } from "./paperclipArchive.test.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const verifierPath = path.join(repositoryRoot, "scripts/paperclip/verify-operation-catalog.mjs");

assert.equal(
  fs.existsSync(verifierPath),
  true,
  "missing GREEN implementation scripts/paperclip/verify-operation-catalog.mjs",
);

const {
  DISABLED_REASON_CODES,
  canonicalCatalogDigest,
  collectOperationCoverage,
  validateOperationCatalog,
} = await import(pathToFileURL(verifierPath).href);

const sourceTree = "43c60f4c1a0b1610070ce407addbed2482d9ee68";

function operation(overrides = {}) {
  return {
    operationId: "companies.list.v1",
    capabilityMethod: "transport.request",
    requestSchemaId: "companies.list.request.v1",
    responseSchemaId: "companies.list.response.v1",
    eventSchemaId: null,
    mainTarget: { method: "GET", pathTemplate: "/companies" },
    idBindings: [],
    actorScopes: ["board"],
    sideEffect: "read_only",
    stream: "none",
    maxRequestBytes: 1024,
    maxResponseBytes: 262144,
    maxFrameBytes: 0,
    timeoutMs: 5000,
    initialCreditBytes: 0,
    sourceAnchorId: "http:get:/companies",
    ...overrides,
  };
}

function catalog(overrides = {}) {
  return {
    catalogVersion: 1,
    protocolVersion: 1,
    sourceTree,
    operations: [operation()],
    disabled: [
      {
        sourceAnchorId: "http:post:/plugins/install",
        surface: "server-route",
        stableReason: "runtime_server_plugin_disabled",
      },
    ],
    ...overrides,
  };
}

const fixtureCoverage = {
  uiCallsites: [
    {
      capabilityMethod: "transport.request",
      method: "GET",
      pathTemplate: "/companies",
      sourceAnchorId: "http:get:/companies",
    },
  ],
  serverRoutes: [
    {
      capabilityMethod: "transport.request",
      method: "GET",
      pathTemplate: "/companies",
      sourceAnchorId: "http:get:/companies",
    },
    {
      capabilityMethod: "transport.request",
      method: "POST",
      pathTemplate: "/plugins/install",
      sourceAnchorId: "http:post:/plugins/install",
    },
  ],
};

test("accepts only the exact closed catalog schema", () => {
  assert.deepEqual(DISABLED_REASON_CODES, [
    "board_chat_disabled",
    "embedded_policy_disabled",
    "not_reachable_from_embedded_ui",
    "runtime_server_plugin_disabled",
    "runtime_ui_plugin_disabled",
    "unsupported_transport_shape",
  ]);

  const result = validateOperationCatalog(catalog(), {
    coverage: fixtureCoverage,
    expectedProtocolVersion: 1,
    expectedSourceTree: sourceTree,
  });
  assert.equal(result.operationCount, 1);
  assert.equal(result.disabledCount, 1);
  assert.equal(result.coverageEvidenceDigest.length, 64);
  assert.equal(canonicalCatalogDigest(catalog()).length, 64);

  for (const [label, invalid] of [
    ["unknown root", catalog({ extra: true })],
    ["unknown operation", catalog({ operations: [operation({ extra: true })] })],
    ["unknown target", catalog({ operations: [operation({ mainTarget: { method: "GET", pathTemplate: "/companies", extra: true } })] })],
    ["unknown disabled", catalog({ disabled: [{ ...catalog().disabled[0], extra: true }] })],
  ]) {
    assert.throws(
      () => validateOperationCatalog(invalid, {
        coverage: fixtureCoverage,
        expectedProtocolVersion: 1,
        expectedSourceTree: sourceTree,
      }),
      { code: "INVALID_OPERATION_CATALOG" },
      label,
    );
  }
});

test("rejects aliases, open routing fields, invalid enums, and unbounded values", () => {
  const invalidOperations = [
    operation({ routeId: "companies" }),
    operation({ generic: true }),
    operation({ pattern: "*" }),
    operation({ wildcard: true }),
    operation({ fallback: true }),
    operation({ url: "https://example.test" }),
    operation({ path: "/companies" }),
    operation({ headers: { authorization: "renderer-owned" } }),
    operation({ sideEffect: "unknown" }),
    operation({ stream: "chunked" }),
    operation({ capabilityMethod: "transport.any" }),
    operation({ maxRequestBytes: 0 }),
    operation({ maxResponseBytes: Number.MAX_SAFE_INTEGER }),
  ];

  for (const invalidOperation of invalidOperations) {
    assert.throws(
      () => validateOperationCatalog(catalog({ operations: [invalidOperation] }), {
        coverage: fixtureCoverage,
        expectedProtocolVersion: 1,
        expectedSourceTree: sourceTree,
      }),
      { code: "INVALID_OPERATION_CATALOG" },
    );
  }

  for (const stableReason of ["unknown", "generic", "fallback", "*"]) {
    assert.throws(
      () => validateOperationCatalog(catalog({
        disabled: [{ ...catalog().disabled[0], stableReason }],
      }), {
        coverage: fixtureCoverage,
        expectedProtocolVersion: 1,
        expectedSourceTree: sourceTree,
      }),
      { code: "INVALID_OPERATION_CATALOG" },
    );
  }
});

test("requires bidirectional exact callsite and handler coverage", () => {
  const options = {
    coverage: fixtureCoverage,
    expectedProtocolVersion: 1,
    expectedSourceTree: sourceTree,
  };

  for (const invalid of [
    catalog({ operations: [] }),
    catalog({ operations: [operation(), operation({ operationId: "companies.list.again.v1" })] }),
    catalog({ operations: [operation({ mainTarget: { method: "POST", pathTemplate: "/companies" } })] }),
    catalog({ disabled: [] }),
    catalog({ disabled: [...catalog().disabled, catalog().disabled[0]] }),
  ]) {
    assert.throws(
      () => validateOperationCatalog(invalid, options),
      { code: "OPERATION_COVERAGE_MISMATCH" },
    );
  }
});

test("enumerates the locked candidate patch stack without zero-count discovery", async () => {
  const coverage = await collectOperationCoverage({
    anchorManifestPath: path.join(repositoryRoot, "vendor/paperclip/paperclip.anchor-manifest.json"),
    patchPaths: [
      "0001-embedded-policy.patch",
      "0002-embedded-guard.patch",
      "0003-ui-embed-entry.patch",
      "0004-ui-host-adapters.patch",
      "0005-board-chat-policy.patch",
      "0006-executable-plugin-policy.patch",
      "0007-no-auto-workspace-triggers.patch",
      "0008-skill-import-copy.patch",
    ].map((file) => path.join(repositoryRoot, "vendor/paperclip/patches", file)),
    repositoryRoot,
    sourceRoot: path.join(repositoryRoot, "vendor/paperclip/upstream"),
  });

  assert.equal(coverage.sourceTree, sourceTree);
  assert.ok(coverage.uiCallsites.length > 0, "UI transport callsites must not collect zero");
  assert.ok(coverage.serverRoutes.length > 0, "embedded server routes must not collect zero");
  assert.deepEqual(
    [...new Set(coverage.uiCallsites.map((entry) => entry.capabilityMethod))].sort(),
    [
      "transport.openByteStream",
      "transport.openTerminal",
      "transport.request",
      "transport.subscribeLive",
      "transport.subscribePlugin",
    ],
  );
  assert.equal(
    new Set(coverage.uiCallsites.map((entry) => entry.sourceAnchorId)).size,
    coverage.uiCallsites.length,
  );
  assert.equal(
    new Set(coverage.serverRoutes.map((entry) => entry.sourceAnchorId)).size,
    coverage.serverRoutes.length,
  );
});

test("verifies the fixed epoch-26 operation authority in release mode", () => {
  const root = archiveRoot(26);
  const sourceLockPath = "vendor/paperclip/source-locks/epoch-26.json";
  const report = validateSourceLock({
    lock: JSON.parse(fs.readFileSync(path.join(root, sourceLockPath), "utf8")),
    mode: "release",
    repositoryRoot: root,
    sourceLockPath,
    through: null,
  });
  assert.equal(report.status, "pass");
  assert.equal(report.mode, "release");
  assert.equal(report.lockEpoch, 26);
  assert.equal(report.patches.length, 41);
  assert.equal(
    report.sourceLockDigest,
    "4fcbad156d5317ffa62cb630c561d2a624401165727280d100d2f3608c865bbd",
  );
});

test("verifies the active epoch-30 operation authority in release mode", () => {
  const result = spawnSync(process.execPath, [verifierPath, "--mode=release"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    shell: false,
  });

  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "pass");
  assert.equal(report.mode, "release");
  assert.equal(report.lockEpoch, 30);
  assert.equal(report.patchCount, 47);
  assert.equal(report.callsiteCount, 29);
  assert.equal(report.handlerCount, 29);
  assert.equal(report.operationCount, 29);
  assert.equal(report.registryDefinitionCount, 58);
  assert.equal(
    report.sourceLockDigest,
    "adbd188417c9f43e909247948b7b7317fc8ad1a1afb40ae425b7c953afbc58b3",
  );
});

const lockedOperationDescriptors = [
  ["paperclip.embedded.companies.list.v2", "transport.request", "GET", "/companies", [], "read_only"],
  ["paperclip.embedded.projects.list.v2", "transport.request", "GET", "/companies/{companyId}/projects", ["companyId"], "read_only"],
  ["paperclip.embedded.projects.get.v2", "transport.request", "GET", "/projects/{id}", ["id"], "read_only"],
  ["paperclip.embedded.projects.update.v2", "transport.request", "PATCH", "/projects/{id}", ["id"], "mutating"],
  ["paperclip.embedded.issues.list.v2", "transport.request", "GET", "/companies/{companyId}/issues", ["companyId"], "read_only"],
  ["paperclip.embedded.issues.get.v2", "transport.request", "GET", "/issues/{id}", ["id"], "read_only"],
  ["paperclip.embedded.issues.create.v2", "transport.request", "POST", "/companies/{companyId}/issues", ["companyId"], "mutating"],
  ["paperclip.embedded.issues.update.v2", "transport.request", "PATCH", "/issues/{id}", ["id"], "mutating"],
  ["paperclip.embedded.issues.comments.list.v2", "transport.request", "GET", "/issues/{id}/comments", ["id"], "read_only"],
  ["paperclip.embedded.issues.comments.add.v2", "transport.request", "POST", "/issues/{id}/comments", ["id"], "mutating"],
  ["paperclip.embedded.agents.list.v2", "transport.request", "GET", "/companies/{companyId}/agents", ["companyId"], "read_only"],
  ["paperclip.embedded.agents.get.v2", "transport.request", "GET", "/agents/{id}", ["id"], "read_only"],
  ["paperclip.embedded.agents.create.v2", "transport.request", "POST", "/companies/{companyId}/agents", ["companyId"], "mutating"],
  ["paperclip.embedded.agents.update.v2", "transport.request", "PATCH", "/agents/{id}", ["id"], "mutating"],
  ["paperclip.embedded.agents.pause.v2", "transport.request", "POST", "/agents/{id}/pause", ["id"], "mutating"],
  ["paperclip.embedded.agents.resume.v2", "transport.request", "POST", "/agents/{id}/resume", ["id"], "mutating"],
  ["paperclip.embedded.agents.wakeup.v2", "transport.request", "POST", "/agents/{id}/wakeup", ["id"], "mutating"],
  ["paperclip.embedded.runs.list.v2", "transport.request", "GET", "/issues/{id}/runs", ["id"], "read_only"],
  ["paperclip.embedded.sessions.list.v2", "transport.request", "GET", "/agents/{id}/task-sessions", ["id"], "read_only"],
  ["paperclip.embedded.skills.list.v2", "transport.request", "GET", "/companies/{companyId}/skills", ["companyId"], "read_only"],
  ["paperclip.embedded.approvals.list.v2", "transport.request", "GET", "/companies/{companyId}/approvals", ["companyId"], "read_only"],
  ["paperclip.embedded.approvals.get.v2", "transport.request", "GET", "/approvals/{id}", ["id"], "read_only"],
  ["paperclip.embedded.approvals.approve.v2", "transport.request", "POST", "/approvals/{id}/approve", ["id"], "mutating"],
  ["paperclip.embedded.approvals.reject.v2", "transport.request", "POST", "/approvals/{id}/reject", ["id"], "mutating"],
  ["paperclip.embedded.costs.summary.v2", "transport.request", "GET", "/companies/{companyId}/costs/summary", ["companyId"], "read_only"],
  ["paperclip.embedded.boardchat.open.v2", "transport.openByteStream", "POST", "/board/chat/stream", ["companyId", "issueId"], "mutating"],
  ["paperclip.embedded.live.subscribe.v2", "transport.subscribeLive", "GET", "/companies/{companyId}/events/ws", ["companyId"], "read_only"],
  ["paperclip.embedded.plugins.subscribe.v2", "transport.subscribePlugin", "GET", "/plugins/{pluginId}/bridge/stream/{streamId}", ["pluginId", "streamId"], "read_only"],
  ["paperclip.embedded.terminal.open.v2", "transport.openTerminal", "GET", "/environment-custom-image-setup-sessions/{setupSessionId}/terminal/ws", ["setupSessionId"], "mutating"],
];

function lockedCatalog() {
  return {
    catalogVersion: 2,
    protocolVersion: 1,
    sourceTree,
    disabled: [],
    operations: lockedOperationDescriptors.map(([
      operationId,
      capabilityMethod,
      method,
      pathTemplate,
      idBindings,
      sideEffect,
    ]) => {
      const streaming = capabilityMethod !== "transport.request";
      const stream = new Map([
        ["transport.openByteStream", "byte-stream"],
        ["transport.openTerminal", "websocket"],
        ["transport.subscribeLive", "websocket"],
        ["transport.subscribePlugin", "sse"],
      ]).get(capabilityMethod) ?? "none";
      const sourceAnchorId = new Map([
        ["transport.openByteStream", "byte-stream"],
        ["transport.openTerminal", "terminal-ws"],
        ["transport.request", "http"],
        ["transport.subscribeLive", "live-ws"],
        ["transport.subscribePlugin", "plugin-sse"],
      ]).get(capabilityMethod) + `:${method.toLowerCase()}:${
        operationId === "paperclip.embedded.plugins.subscribe.v2"
          ? "/plugins/{pluginId}/bridge/stream/{channel}"
          : pathTemplate
      }`;
      return {
        operationId,
        capabilityMethod,
        requestSchemaId: `${operationId}.request.v2`,
        responseSchemaId: streaming ? null : `${operationId}.response.v2`,
        eventSchemaId: streaming ? `${operationId}.event.v2` : null,
        mainTarget: { method, pathTemplate },
        idBindings,
        actorScopes: ["board"],
        sideEffect,
        stream,
        maxRequestBytes: 1048576,
        maxResponseBytes: 16777216,
        maxFrameBytes: streaming ? 1048576 : 0,
        timeoutMs: 120000,
        initialCreditBytes: streaming ? 1048576 : 0,
        sourceAnchorId,
      };
    }),
  };
}

test("binds R11 literal calls, catalog, registry, and server handlers four ways", async () => {
  const verifier = await import(pathToFileURL(verifierPath).href);
  assert.equal(
    typeof verifier.canonicalRegistryDigest,
    "function",
    "canonical registry digest export is required",
  );
  assert.equal(
    typeof verifier.validateLockedOperationAuthority,
    "function",
    "four-way locked authority verifier export is required",
  );
  assert.equal(
    typeof verifier.validatePatchedOperationAuthority,
    "function",
    "already-patched source authority verifier export is required",
  );
  const registry = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, "config/paperclip-transport-schemas.json"), "utf8"),
  );
  const catalog = lockedCatalog();
  const epoch26Lock = JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, "vendor/paperclip/source-locks/epoch-26.json"),
      "utf8",
    ),
  );
  assert.equal(epoch26Lock.patches.length, 41);
  assert.equal(
    epoch26Lock.patches.at(-1).file,
    "vendor/paperclip/patches/1033-embedded-native-professional-mode.patch",
  );
  const patchPaths = epoch26Lock.patches.map(({ file }) => path.join(repositoryRoot, file));
  const options = {
    anchorManifestPath: path.join(repositoryRoot, "vendor/paperclip/paperclip.anchor-manifest.json"),
    catalog,
    expectedCatalogDigest: canonicalCatalogDigest(catalog),
    expectedRegistryDigest: verifier.canonicalRegistryDigest(registry),
    patchPaths,
    registry,
    sourceRoot: path.join(repositoryRoot, "vendor/paperclip/upstream"),
  };
  const report = await verifier.validateLockedOperationAuthority(options);
  assert.deepEqual(
    {
      callsiteCount: report.callsiteCount,
      catalogVersion: report.catalogVersion,
      handlerCount: report.handlerCount,
      operationCount: report.operationCount,
      registryDefinitionCount: report.registryDefinitionCount,
      sourceTree: report.sourceTree,
    },
    {
      callsiteCount: 29,
      catalogVersion: 2,
      handlerCount: 29,
      operationCount: 29,
      registryDefinitionCount: 58,
      sourceTree,
    },
  );
  for (const digest of [
    report.canonicalCatalogDigest,
    report.canonicalRegistryDigest,
    report.coverageEvidenceDigest,
  ]) {
    assert.match(digest, /^[a-f0-9]{64}$/);
  }

  const invalidCatalogs = [
    { ...catalog, catalogVersion: 1 },
    { ...catalog, operations: catalog.operations.slice(1) },
    {
      ...catalog,
      operations: [
        { ...catalog.operations[0], operationId: "paperclip.request.get.companies.derivedhash.v2" },
        ...catalog.operations.slice(1),
      ],
    },
    {
      ...catalog,
      operations: [
        { ...catalog.operations[0], sideEffect: "mutating" },
        ...catalog.operations.slice(1),
      ],
    },
    {
      ...catalog,
      operations: [
        { ...catalog.operations[0], actorScopes: ["public_health"] },
        ...catalog.operations.slice(1),
      ],
    },
    {
      ...catalog,
      operations: [
        { ...catalog.operations[0], maxResponseBytes: 16777215 },
        ...catalog.operations.slice(1),
      ],
    },
    {
      ...catalog,
      operations: [
        { ...catalog.operations[0], sourceAnchorId: "http:get:/companies-drift" },
        ...catalog.operations.slice(1),
      ],
    },
  ];
  for (const invalidCatalog of invalidCatalogs) {
    await assert.rejects(
      () => verifier.validateLockedOperationAuthority({ ...options, catalog: invalidCatalog }),
      (error) => typeof error?.code === "string",
    );
  }

  const invalidRegistry = structuredClone(registry);
  delete invalidRegistry.definitions[catalog.operations[0].requestSchemaId];
  await assert.rejects(
    () => verifier.validateLockedOperationAuthority({ ...options, registry: invalidRegistry }),
    (error) => typeof error?.code === "string",
  );
  await assert.rejects(
    () => verifier.validateLockedOperationAuthority({
      ...options,
      expectedCatalogDigest: "0".repeat(64),
    }),
    (error) => error?.code === "OPERATION_AUTHORITY_DIGEST_MISMATCH",
  );
  await assert.rejects(
    () => verifier.validateLockedOperationAuthority({
      ...options,
      expectedRegistryDigest: "0".repeat(64),
    }),
    (error) => error?.code === "OPERATION_AUTHORITY_DIGEST_MISMATCH",
  );
});
