import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const operationsPath = "ui/src/embed/operations.ts";
const facadeMethods = new Set([
  "openByteStream",
  "openTerminal",
  "request",
  "subscribeLive",
  "subscribePlugin",
]);
const expectedCalls = new Map([
  ["paperclip.embedded.agents.create.v2", ["request", ["adapterType", "companyId", "name"]]],
  ["paperclip.embedded.agents.get.v2", ["request", ["id"]]],
  ["paperclip.embedded.agents.list.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.agents.pause.v2", ["request", ["id"]]],
  ["paperclip.embedded.agents.resume.v2", ["request", ["id"]]],
  ["paperclip.embedded.agents.update.v2", ["request", ["id"]]],
  ["paperclip.embedded.agents.wakeup.v2", ["request", ["id"]]],
  ["paperclip.embedded.approvals.approve.v2", ["request", ["id"]]],
  ["paperclip.embedded.approvals.get.v2", ["request", ["id"]]],
  ["paperclip.embedded.approvals.list.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.approvals.reject.v2", ["request", ["id"]]],
  [
    "paperclip.embedded.boardchat.open.v2",
    ["openByteStream", ["companyId", "issueId", "prompt"]],
  ],
  ["paperclip.embedded.companies.list.v2", ["request", []]],
  ["paperclip.embedded.costs.summary.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.issues.comments.add.v2", ["request", ["body", "id"]]],
  ["paperclip.embedded.issues.comments.list.v2", ["request", ["id"]]],
  ["paperclip.embedded.issues.create.v2", ["request", ["companyId", "title"]]],
  ["paperclip.embedded.issues.get.v2", ["request", ["id"]]],
  ["paperclip.embedded.issues.list.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.issues.update.v2", ["request", ["id"]]],
  ["paperclip.embedded.live.subscribe.v2", ["subscribeLive", ["companyId"]]],
  [
    "paperclip.embedded.plugins.subscribe.v2",
    ["subscribePlugin", ["pluginId", "streamId"]],
  ],
  ["paperclip.embedded.projects.list.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.projects.get.v2", ["request", ["id"]]],
  ["paperclip.embedded.projects.update.v2", ["request", ["id"]]],
  ["paperclip.embedded.runs.list.v2", ["request", ["id"]]],
  ["paperclip.embedded.sessions.list.v2", ["request", ["id"]]],
  ["paperclip.embedded.skills.list.v2", ["request", ["companyId"]]],
  ["paperclip.embedded.terminal.open.v2", ["openTerminal", ["setupSessionId"]]],
]);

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

function sourceFor(node, sourceFile) {
  return sourceFile.text.slice(node.getStart(sourceFile), node.getEnd());
}

test("keeps all twenty-nine business facade calls literal with exact closed input keys", () => {
  const absolutePath = path.join(upstreamRoot, operationsPath);
  assert.equal(fs.existsSync(absolutePath), true, `missing ${operationsPath}`);
  const source = fs.readFileSync(absolutePath, "utf8");
  const sourceFile = ts.createSourceFile(
    operationsPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const actualCalls = new Map();

  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      facadeMethods.has(node.expression.name.text)
    ) {
      assert.ok(
        ts.isIdentifier(node.expression.expression) &&
          node.expression.expression.text === "transport",
        `${operationsPath}: facade receiver must be the typed transport parameter`,
      );
      assert.equal(node.arguments.length, 1, `${operationsPath}: facade call arity drifted`);
      const argument = node.arguments[0];
      assert.ok(
        argument && ts.isObjectLiteralExpression(argument),
        `${operationsPath}: facade input must be an object literal`,
      );
      const operation = property(argument, "operationId");
      const input = property(argument, "input");
      assert.ok(
        operation && ts.isStringLiteralLike(operation.initializer),
        `${operationsPath}: operationId must be a string literal`,
      );
      assert.ok(
        input && ts.isObjectLiteralExpression(input.initializer),
        `${operationsPath}: input must be a closed object literal`,
      );
      assert.deepEqual(
        argument.properties.map((candidate) => propertyName(candidate.name)).sort(),
        ["input", "operationId"],
        `${operationsPath}: call object keys must be exact`,
      );
      const inputKeys = input.initializer.properties.map((inputProperty) => {
        assert.ok(
          ts.isPropertyAssignment(inputProperty) || ts.isShorthandPropertyAssignment(inputProperty),
          `${operationsPath}: spread or computed input is forbidden`,
        );
        const name = propertyName(inputProperty.name);
        assert.ok(name, `${operationsPath}: input key must be static`);
        return name;
      });
      const operationId = operation.initializer.text;
      assert.equal(actualCalls.has(operationId), false, `duplicate callsite ${operationId}`);
      actualCalls.set(operationId, [node.expression.name.text, inputKeys.sort()]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  assert.equal(actualCalls.size, 29, "literal business callsite count drifted");
  assert.deepEqual([...actualCalls.keys()].sort(), [...expectedCalls.keys()].sort());
  for (const [operationId, expected] of expectedCalls) {
    assert.deepEqual(actualCalls.get(operationId), expected, `${operationId} authority drifted`);
  }
});

test("keeps response helpers authority-free and preserves strict response validation", () => {
  const source = fs.readFileSync(path.join(upstreamRoot, operationsPath), "utf8");
  const sourceFile = ts.createSourceFile(
    operationsPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const responseHelpers = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body) continue;
    const body = sourceFor(statement.body, sourceFile);
    const isAsync = statement.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
    );
    if (isAsync && /\bvalidateRecords?\s*\(/.test(body)) responseHelpers.push(statement);
  }

  assert.equal(responseHelpers.length, 2, "expected two authority-free response helpers");
  for (const helper of responseHelpers) {
    const parameterNames = helper.parameters.map((parameter) => sourceFor(parameter.name, sourceFile));
    assert.equal(
      parameterNames.some((name) => ["call", "operationId", "transport"].includes(name)),
      false,
      `${helper.name.text} must not accept authority`,
    );
    assert.doesNotMatch(
      sourceFor(helper.body, sourceFile),
      /\.(?:openByteStream|openTerminal|request|subscribeLive|subscribePlugin)\s*\(/,
      `${helper.name.text} must not invoke the facade`,
    );
  }

  assert.match(source, /function responseError\(\)/);
  assert.match(source, /EMBEDDED_OPERATION_RESPONSE_INVALID/);
  assert.match(source, /function hasExactKeys\(/);
  assert.match(source, /Reflect\.ownKeys\(value\)/);
  assert.match(source, /keys\.length !== expected\.length/);
  assert.match(source, /function validateRecord\(/);
  assert.match(source, /hasExactKeys\(value, \["id", "label"\]\)/);
  assert.match(source, /function validateRecords\(/);
  assert.match(source, /!Array\.isArray\(value\) \|\| value\.length > 10_000/);
  assert.match(source, /Object\.freeze\(value\.map\(validateRecord\)\)/);
});
