import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  canonicalCatalogDigest,
  canonicalRegistryDigest,
  validatePatchedOperationAuthority,
} from "../../scripts/paperclip/verify-operation-catalog.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const catalogPath = path.join(repositoryRoot, "config/paperclip-transport-operations.json");
const registryPath = path.join(repositoryRoot, "config/paperclip-transport-schemas.json");
const sourceTree = "43c60f4c1a0b1610070ce407addbed2482d9ee68";
const requiredCoreOperationIds = [
  "paperclip.embedded.agents.create.v2",
  "paperclip.embedded.agents.get.v2",
  "paperclip.embedded.agents.list.v2",
  "paperclip.embedded.agents.pause.v2",
  "paperclip.embedded.agents.resume.v2",
  "paperclip.embedded.agents.update.v2",
  "paperclip.embedded.agents.wakeup.v2",
  "paperclip.embedded.approvals.approve.v2",
  "paperclip.embedded.approvals.get.v2",
  "paperclip.embedded.approvals.list.v2",
  "paperclip.embedded.approvals.reject.v2",
  "paperclip.embedded.boardchat.open.v2",
  "paperclip.embedded.companies.list.v2",
  "paperclip.embedded.costs.summary.v2",
  "paperclip.embedded.issues.comments.add.v2",
  "paperclip.embedded.issues.comments.list.v2",
  "paperclip.embedded.issues.create.v2",
  "paperclip.embedded.issues.get.v2",
  "paperclip.embedded.issues.list.v2",
  "paperclip.embedded.issues.update.v2",
  "paperclip.embedded.live.subscribe.v2",
  "paperclip.embedded.plugins.subscribe.v2",
  "paperclip.embedded.projects.get.v2",
  "paperclip.embedded.projects.list.v2",
  "paperclip.embedded.projects.update.v2",
  "paperclip.embedded.runs.list.v2",
  "paperclip.embedded.sessions.list.v2",
  "paperclip.embedded.skills.list.v2",
  "paperclip.embedded.terminal.open.v2",
];

test("catalog exactly covers the patched literal UI and embedded server authority", async () => {
  assert.equal(fs.existsSync(catalogPath), true, "missing fixed operation catalog");
  assert.equal(fs.existsSync(registryPath), true, "missing fixed operation schema registry");
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));

  assert.equal(
    catalog.catalogVersion,
    2,
    "epoch-1 catalogVersion 1 / derived path authority must be replaced by fixed v2 literals",
  );
  assert.deepEqual(
    catalog.operations.map(({ operationId }) => operationId).sort(),
    requiredCoreOperationIds,
    "the complete embedded Core reachable set must be present exactly once",
  );
  assert.equal(
    catalog.operations.some(({ operationId }) => /^paperclip\.(?:request|stream)\./.test(operationId)),
    false,
    "derived path/hash operation IDs are forbidden",
  );

  const report = await validatePatchedOperationAuthority({
    catalog,
    expectedCatalogDigest: canonicalCatalogDigest(catalog),
    expectedRegistryDigest: canonicalRegistryDigest(registry),
    registry,
    sourceRoot: repositoryRoot,
    sourceTree,
  });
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
  assert.match(report.canonicalCatalogDigest, /^[0-9a-f]{64}$/);
  assert.match(report.canonicalRegistryDigest, /^[0-9a-f]{64}$/);
  assert.match(report.coverageEvidenceDigest, /^[0-9a-f]{64}$/);
});
