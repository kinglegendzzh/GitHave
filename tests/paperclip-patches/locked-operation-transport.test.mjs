import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const facadePath = "ui/src/embed/locked-operation-transport.ts";
const appPath = "ui/src/App.tsx";
const apiClientPath = "ui/src/api/client.ts";
const entryPath = "ui/src/embed.tsx";
const handlerPath = "server/src/embedded-operation-handlers.ts";
const facadeMethods = new Set([
  "openByteStream",
  "openTerminal",
  "request",
  "subscribeLive",
  "subscribePlugin",
]);
const forbiddenInputKeys = new Set([
  "channel",
  "command",
  "cwd",
  "executable",
  "headers",
  "method",
  "path",
  "port",
  "routeId",
  "shell",
  "token",
  "url",
]);

function read(relativePath) {
  return fs.readFileSync(path.join(upstreamRoot, ...relativePath.split("/")), "utf8");
}

function propertyName(node) {
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  return null;
}

function property(objectLiteral, name) {
  return objectLiteral.properties.find(
    (candidate) =>
      ts.isPropertyAssignment(candidate) && propertyName(candidate.name) === name,
  );
}

function collectFacadeCalls(relativePath, source) {
  const sourceFile = ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const calls = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "transport" &&
      facadeMethods.has(node.expression.name.text)
    ) {
      const argument = node.arguments[0];
      assert.ok(
        argument && ts.isObjectLiteralExpression(argument),
        `${relativePath}: facade input must be an object literal`,
      );
      const operation = property(argument, "operationId");
      const input = property(argument, "input");
      assert.ok(
        operation && ts.isStringLiteralLike(operation.initializer),
        `${relativePath}: operationId must be a string literal`,
      );
      assert.ok(
        input && ts.isObjectLiteralExpression(input.initializer),
        `${relativePath}: input must be a closed object literal`,
      );
      for (const inputProperty of input.initializer.properties) {
        assert.ok(
          ts.isPropertyAssignment(inputProperty) || ts.isShorthandPropertyAssignment(inputProperty),
          `${relativePath}: spread/computed transport input is forbidden`,
        );
        const name = propertyName(inputProperty.name);
        assert.ok(name && !forbiddenInputKeys.has(name), `${relativePath}: forbidden input key ${name}`);
      }
      calls.push({
        capabilityMethod: `transport.${node.expression.name.text}`,
        operationId: operation.initializer.text,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
}

function resolveModule(fromFile, specifier) {
  if (!specifier.startsWith(".")) return null;
  const candidate = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  for (const suffix of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const relativePath = `${candidate}${suffix}`;
    const absolutePath = path.join(upstreamRoot, ...relativePath.split("/"));
    if (fs.existsSync(absolutePath) && fs.statSync(absolutePath).isFile()) return relativePath;
  }
  return null;
}

function collectEmbeddedGraph(entryPath) {
  const pending = [entryPath];
  const visited = new Map();
  while (pending.length > 0) {
    const relativePath = pending.pop();
    if (visited.has(relativePath) || relativePath.endsWith(".css")) continue;
    const source = read(relativePath);
    visited.set(relativePath, source);
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      relativePath.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node) => {
      let specifier = null;
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        specifier = node.moduleSpecifier.text;
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifier = node.arguments[0].text;
      }
      if (specifier !== null) {
        const resolved = resolveModule(relativePath, specifier);
        if (resolved !== null) pending.push(resolved);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return visited;
}

test("locks every embedded business call behind literal typed operation authority", () => {
  for (const relativePath of [facadePath, appPath, handlerPath]) {
    assert.equal(fs.existsSync(path.join(upstreamRoot, relativePath)), true, `missing ${relativePath}`);
  }
  const graph = collectEmbeddedGraph(entryPath);
  assert.ok(graph.has(facadePath), "embedded graph does not reach the locked facade");
  assert.ok(graph.has(appPath), "embedded graph does not reach the upstream App");
  assert.ok(graph.has(apiClientPath), "embedded graph does not reach the adapter-backed API client");
  assert.equal(graph.has("ui/src/embed/EmbeddedWorkspaceApp.tsx"), false);
  const authoritySeams = [read(entryPath), read(facadePath)].join("\n");
  assert.doesNotMatch(
    authoritySeams,
    /\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource)\b|https?:\/\/|\bapi\.(?:get|post|put|patch|delete)\s*\(/,
  );
  assert.doesNotMatch(
    authoritySeams,
    /\b(?:routeId|headers|authorization|bearer|token|pathname|baseUrl|PortEnvelope)\b/i,
  );

  const entry = read(entryPath);
  assert.match(entry, /installEmbeddedApiAdapter\s*\(/);
  assert.ok(
    entry.indexOf("installEmbeddedApiAdapter(") < entry.indexOf("productionController.mount("),
    "the exact embedded adapter must be installed before the upstream App renders",
  );
  const apiClient = read(apiClientPath);
  assert.ok(
    apiClient.indexOf("if (embeddedAdapter !== null)") < apiClient.indexOf("await fetch("),
    "embedded requests must take the locked adapter branch before standalone fetch",
  );

  const calls = [...graph.entries()].flatMap(([relativePath, source]) =>
    collectFacadeCalls(relativePath, source),
  );
  assert.ok(calls.length >= 13, "Core domain operation coverage is incomplete");
  assert.deepEqual(
    [...new Set(calls.map((call) => call.capabilityMethod))].sort(),
    [...facadeMethods].map((method) => `transport.${method}`).sort(),
  );
  assert.equal(new Set(calls.map((call) => call.operationId)).size, calls.length);
  for (const call of calls) {
    assert.match(call.operationId, /^paperclip\.embedded\.[a-z0-9.]+\.v2$/);
  }
  for (const domain of [
    "companies",
    "projects",
    "issues",
    "agents",
    "runs",
    "sessions",
    "skills",
    "approvals",
    "costs",
  ]) {
    assert.ok(
      calls.some((call) => call.operationId.includes(`.${domain}.`)),
      `missing reachable ${domain} operation`,
    );
  }

  const handlerIds = [...read(handlerPath).matchAll(/operationId:\s*["']([^"']+)["']/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(handlerIds.sort(), calls.map((call) => call.operationId).sort());
});

test("keeps browser authority outside the embedded graph and does not expand future surfaces", () => {
  const browserMain = read("ui/src/main.tsx");
  const browserClient = read("ui/src/api/client.ts");
  assert.match(browserMain, /import\(["']\.\/App["']\)|from\s+["']\.\/App["']/);
  assert.match(browserClient, /\bfetch\s*\(/);

  const candidateSources = [read(facadePath), read(handlerPath)].join("\n");
  assert.doesNotMatch(candidateSources, /\b(?:Hand|lease|fencing|autoWorkspace|autoMutation)\b/);
  assert.doesNotMatch(candidateSources, /installPlugin|discoverPlugin|runtimePlugin|npm\s+install/i);
  assert.doesNotMatch(candidateSources, /\b(?:routeId|PortEnvelope)\b/);
});
