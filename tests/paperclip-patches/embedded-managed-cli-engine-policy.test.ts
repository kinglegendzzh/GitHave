import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function upstreamPath(relativePath: string): string {
  return path.join(upstreamRoot, ...relativePath.split("/"));
}

function readUpstream(relativePath: string): string {
  return fs.readFileSync(upstreamPath(relativePath), "utf8");
}

async function importUpstream(relativePath: string): Promise<Record<string, unknown>> {
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
}

type EnginePolicyInput = {
  adapterType: string | null | undefined;
  config: Record<string, unknown>;
  env: Record<string, string | undefined>;
};

type EnforceEmbeddedManagedCliEngine = (
  input: EnginePolicyInput,
) => Record<string, unknown>;

const embeddedEnv = {
  GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: "githave-embedded-v1",
};

function expectDenied(
  enforce: EnforceEmbeddedManagedCliEngine,
  adapterType: "claude_local" | "codex_local",
  engine: unknown,
): void {
  try {
    enforce({ adapterType, config: { engine }, env: embeddedEnv });
    expect.fail(`embedded ${adapterType} engine ${String(engine)} must be denied`);
  } catch (error) {
    expect(error).toMatchObject({
      code: "GITHAVE_EMBEDDED_MANAGED_ENGINE_DENIED",
      name: "EmbeddedManagedEnginePolicyError",
    });
  }
}

describe("GitHave embedded managed CLI engine policy", () => {
  it("normalizes only Claude and Codex to CLI and rejects every explicit non-CLI engine", async () => {
    const policyModule = await importUpstream("server/src/embedded-policy.ts");
    const policy = policyModule.GITHAVE_EMBEDDED_POLICY as Record<string, unknown>;
    const enforce = policyModule.enforceEmbeddedManagedCliEngine as
      | EnforceEmbeddedManagedCliEngine
      | undefined;

    expect(policy.managedAgentEngines).toEqual({
      claude_local: "cli",
      codex_local: "cli",
    });
    expect(Object.isFrozen(policy.managedAgentEngines)).toBe(true);
    expect(typeof enforce).toBe("function");

    for (const adapterType of ["claude_local", "codex_local"] as const) {
      expect(enforce!({ adapterType, config: { model: "locked" }, env: embeddedEnv })).toEqual({
        engine: "cli",
        model: "locked",
      });
      expect(
        enforce!({ adapterType, config: { engine: "cli", model: "locked" }, env: embeddedEnv }),
      ).toEqual({ engine: "cli", model: "locked" });
      for (const engine of ["auto", "acp", "ACP", "", "other", null, false, 7]) {
        expectDenied(enforce!, adapterType, engine);
      }
    }

    const standalone = { engine: "acp", marker: "standalone" };
    expect(enforce!({ adapterType: "claude_local", config: standalone, env: {} })).toBe(standalone);
    const otherAdapter = { engine: "acp", marker: "other" };
    expect(
      enforce!({ adapterType: "gemini_local", config: otherAdapter, env: embeddedEnv }),
    ).toBe(otherAdapter);
  });

  it("covers every managed persistence, probe, rollback, and final execute boundary", () => {
    const routesSource = readUpstream("server/src/routes/agents.ts");
    const heartbeatSource = readUpstream("server/src/services/heartbeat.ts");

    for (const source of [routesSource, heartbeatSource]) {
      expect(source).toMatch(
        /import\s*\{[^}]*\benforceEmbeddedManagedCliEngine\b[^}]*\}\s*from\s*"\.\.\/embedded-policy\.js";/,
      );
    }

    const normalizeStart = routesSource.indexOf(
      "async function normalizeMediatedAdapterConfigForPersistence",
    );
    const normalizeEnd = routesSource.indexOf(
      "async function normalizeRuntimeConfigAdapterConfigsForPersistence",
      normalizeStart,
    );
    const normalizeRegion = routesSource.slice(normalizeStart, normalizeEnd);
    expect(normalizeStart).toBeGreaterThanOrEqual(0);
    expect(normalizeRegion).toContain("enforceEmbeddedManagedCliEngine({");
    expect(normalizeRegion.indexOf("enforceEmbeddedManagedCliEngine({")).toBeLessThan(
      normalizeRegion.indexOf("assertAdapterConfigConstraints("),
    );

    const runtimeProfilesStart = normalizeEnd;
    const runtimeProfilesEnd = routesSource.indexOf(
      "function generateEd25519PrivateKeyPem",
      runtimeProfilesStart,
    );
    expect(routesSource.slice(runtimeProfilesStart, runtimeProfilesEnd)).toContain(
      "normalizeMediatedAdapterConfigForPersistence({",
    );

    const probeStart = routesSource.indexOf(
      '"/companies/:companyId/adapters/:type/test-environment"',
    );
    const probeEnd = routesSource.indexOf('router.get("/agents/:id/skills"', probeStart);
    const probeRegion = routesSource.slice(probeStart, probeEnd);
    expect(probeRegion.indexOf("enforceEmbeddedManagedCliEngine({")).toBeGreaterThanOrEqual(0);
    expect(probeRegion.indexOf("enforceEmbeddedManagedCliEngine({")).toBeLessThan(
      probeRegion.indexOf("adapter.testEnvironment({"),
    );

    const rollbackStart = routesSource.indexOf(
      'router.post("/agents/:id/config-revisions/:revisionId/rollback"',
    );
    const rollbackEnd = routesSource.indexOf(
      'router.post("/companies/:companyId/agent-hires"',
      rollbackStart,
    );
    const rollbackRegion = routesSource.slice(rollbackStart, rollbackEnd);
    expect(rollbackRegion).toContain("revision.afterConfig");
    expect(rollbackRegion).toContain("listRuntimeModelProfileAdapterConfigs(");
    expect(rollbackRegion.indexOf("enforceEmbeddedManagedCliEngine({")).toBeGreaterThanOrEqual(0);
    expect(rollbackRegion.indexOf("enforceEmbeddedManagedCliEngine({")).toBeLessThan(
      rollbackRegion.indexOf("svc.rollbackConfigRevision("),
    );

    for (const marker of [
      'router.post("/companies/:companyId/agent-hires"',
      'router.post("/companies/:companyId/agents"',
      'router.patch("/agents/:id"',
    ]) {
      const start = routesSource.indexOf(marker);
      expect(start, marker).toBeGreaterThanOrEqual(0);
      expect(routesSource.slice(start, start + 18_000), marker).toContain(
        "normalizeMediatedAdapterConfigForPersistence({",
      );
    }

    expect(heartbeatSource).toMatch(
      /const \{ resolvedConfig,[\s\S]*?await resolveExecutionRunAdapterConfig\([\s\S]*?enforceEmbeddedManagedCliEngine\(\{[\s\S]*?adapter\.getRuntimeCommandSpec\?\.\(runtimeConfig\)[\s\S]*?adapter\.execute\(\{/,
    );
  });

  it("keeps the generic standalone ACP branches present but unreachable from embedded config", () => {
    const claudeAcp = readUpstream("packages/adapters/claude-local/src/server/acp.ts");
    const codexAcp = readUpstream("packages/adapters/codex-local/src/server/acp.ts");
    for (const source of [claudeAcp, codexAcp]) {
      expect(source).toContain('if (raw === "acp") return { engine: "acp", explicit: true };');
      expect(source).toContain('if (raw === "cli") return { engine: "cli", explicit: true };');
      expect(source).toContain('return { engine: "acp", explicit: false };');
    }
  });
});
