import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const temporaryRoots: string[] = [];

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

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function executableFixture(contents = "verified-cli-v1\n") {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "paperclip-verified-cli-")),
  );
  temporaryRoots.push(root);
  const executablePath = path.join(root, "claude");
  fs.writeFileSync(executablePath, contents, { mode: 0o700 });
  const stat = fs.statSync(executablePath, { bigint: true });
  return {
    executablePath,
    authority: {
      cliId: "claude",
      canonicalPath: executablePath,
      fileIdentity: {
        platform: process.platform,
        device: stat.dev.toString(),
        inode: stat.ino.toString(),
        size: Number(stat.size),
        mtimeNs: stat.mtimeNs.toString(),
      },
      sha256: sha256(contents),
      distribution: {
        packageName: "@anthropic-ai/claude-code",
        publisher: "Anthropic",
        registry: "npm",
        provenance: "npm:claude@2.1.220",
        artifactDigest: "a".repeat(64),
      },
      exactVersion: "2.1.220",
      versionOutputDigest: "b".repeat(64),
      healthOutputDigest: "c".repeat(64),
      runtimeManifestDigest: "d".repeat(64),
      sourceLockDigest: "e".repeat(64),
      generation: 9,
      expiresAt: 2_000,
    },
  };
}

type AuthorityRegistry = {
  install(authority: Record<string, unknown>): Promise<void>;
  available(adapterType: string): boolean;
  bindConfig(input: {
    adapterType: string;
    config: Record<string, unknown>;
  }): Record<string, unknown>;
  consumeCommand(input: {
    adapterType: string;
    config: Record<string, unknown>;
  }): Promise<string>;
};

type CreateRegistry = (options: {
  generation: number;
  runtimeManifestDigest: string;
  sourceLockDigest: string;
  now: () => number;
}) => AuthorityRegistry;

function expectDenied(operation: () => unknown | Promise<unknown>, code: string) {
  return expect(Promise.resolve().then(operation)).rejects.toMatchObject({
    code,
    name: "VerifiedManagedExecutableAuthorityError",
  });
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("verified managed CLI executable authority", () => {
  it("binds one exact reopened executable and consumes the authority only once", async () => {
    const authorityModule = await importUpstream(
      "packages/adapter-utils/src/verified-cli-authority.ts",
    );
    const createRegistry = authorityModule.createVerifiedManagedExecutableAuthorityRegistry as
      | CreateRegistry
      | undefined;
    expect(typeof createRegistry).toBe("function");

    const fixture = executableFixture();
    const registry = createRegistry!({
      generation: 9,
      runtimeManifestDigest: "d".repeat(64),
      sourceLockDigest: "e".repeat(64),
      now: () => 1_000,
    });
    await registry.install(fixture.authority);

    expect(registry.available("claude_local")).toBe(true);
    expect(registry.available("codex_local")).toBe(false);
    const originalConfig = { engine: "cli", model: "locked" };
    const bound = registry.bindConfig({ adapterType: "claude_local", config: originalConfig });
    expect(bound).toEqual(originalConfig);
    expect(originalConfig).toEqual({ engine: "cli", model: "locked" });
    expect(Object.keys(bound).sort()).toEqual(["engine", "model"]);
    expect(JSON.stringify(bound)).not.toContain(fixture.executablePath);
    await expectDenied(
      () => registry.bindConfig({
        adapterType: "claude_local",
        config: { ...originalConfig, command: "/tmp/attacker-claude" },
      }),
      "GITHAVE_VERIFIED_CLI_COMMAND_MISMATCH",
    );
    await expectDenied(
      () => registry.bindConfig({ adapterType: "codex_local", config: { engine: "cli" } }),
      "GITHAVE_VERIFIED_CLI_AUTHORITY_UNAVAILABLE",
    );
  });

  it("reopens and rehashes at the final consume boundary, then rejects replay", async () => {
    const authorityModule = await importUpstream(
      "packages/adapter-utils/src/verified-cli-authority.ts",
    );
    const createRegistry = authorityModule.createVerifiedManagedExecutableAuthorityRegistry as CreateRegistry;
    const fixture = executableFixture();
    const registry = createRegistry({
      generation: 9,
      runtimeManifestDigest: "d".repeat(64),
      sourceLockDigest: "e".repeat(64),
      now: () => 1_000,
    });
    await registry.install(fixture.authority);
    const bound = registry.bindConfig({ adapterType: "claude_local", config: { engine: "cli" } });

    await expect(
      registry.consumeCommand({ adapterType: "claude_local", config: bound }),
    ).resolves.toBe(fixture.executablePath);
    expect(registry.available("claude_local")).toBe(false);
    await expectDenied(
      () => registry.consumeCommand({ adapterType: "claude_local", config: bound }),
      "GITHAVE_VERIFIED_CLI_AUTHORITY_UNAVAILABLE",
    );
  });

  it("fails closed on mutation, symlink alias, binding drift, expiry, and open schemas", async () => {
    const authorityModule = await importUpstream(
      "packages/adapter-utils/src/verified-cli-authority.ts",
    );
    const createRegistry = authorityModule.createVerifiedManagedExecutableAuthorityRegistry as CreateRegistry;
    const makeRegistry = (now = 1_000) =>
      createRegistry({
        generation: 9,
        runtimeManifestDigest: "d".repeat(64),
        sourceLockDigest: "e".repeat(64),
        now: () => now,
      });

    {
      const fixture = executableFixture();
      const registry = makeRegistry();
      await registry.install(fixture.authority);
      const bound = registry.bindConfig({ adapterType: "claude_local", config: { engine: "cli" } });
      fs.writeFileSync(fixture.executablePath, "mutated-after-install\n");
      await expectDenied(
        () => registry.consumeCommand({ adapterType: "claude_local", config: bound }),
        "GITHAVE_VERIFIED_CLI_EXECUTABLE_DRIFT",
      );
      expect(registry.available("claude_local")).toBe(false);
    }

    {
      const fixture = executableFixture();
      const aliasPath = `${fixture.executablePath}-alias`;
      fs.symlinkSync(fixture.executablePath, aliasPath);
      await expectDenied(
        () => makeRegistry().install({ ...fixture.authority, canonicalPath: aliasPath }),
        "GITHAVE_VERIFIED_CLI_EXECUTABLE_DRIFT",
      );
    }

    for (const [authorityOverride, expectedCode] of [
      [{ generation: 8 }, "GITHAVE_VERIFIED_CLI_AUTHORITY_BINDING_MISMATCH"],
      [
        { runtimeManifestDigest: "f".repeat(64) },
        "GITHAVE_VERIFIED_CLI_AUTHORITY_BINDING_MISMATCH",
      ],
      [
        { sourceLockDigest: "0".repeat(64) },
        "GITHAVE_VERIFIED_CLI_AUTHORITY_BINDING_MISMATCH",
      ],
      [{ expiresAt: 999 }, "GITHAVE_VERIFIED_CLI_AUTHORITY_EXPIRED"],
      [{ extraAuthority: true }, "GITHAVE_VERIFIED_CLI_AUTHORITY_INVALID"],
    ] as const) {
      const fixture = executableFixture();
      await expectDenied(
        () => makeRegistry().install({ ...fixture.authority, ...authorityOverride }),
        expectedCode,
      );
    }
  });

  it("covers availability, post-merge binding, and both literal final CLI command callsites", () => {
    const authoritySource = readUpstream(
      "packages/adapter-utils/src/verified-cli-authority.ts",
    );
    const routesSource = readUpstream("server/src/routes/agents.ts");
    const heartbeatSource = readUpstream("server/src/services/heartbeat.ts");
    const claudeSource = readUpstream("packages/adapters/claude-local/src/server/execute.ts");
    const codexSource = readUpstream("packages/adapters/codex-local/src/server/execute.ts");

    expect(authoritySource).not.toMatch(/process\.env|\bPATH\b|console\.|JSON\.stringify\s*\(\s*authority/);
    expect(authoritySource).toContain("fs.realpath");
    expect(authoritySource).toContain("createHash(\"sha256\")");

    const probeStart = routesSource.indexOf(
      '"/companies/:companyId/adapters/:type/test-environment"',
    );
    const probeEnd = routesSource.indexOf('router.get("/agents/:id/skills"', probeStart);
    const probeRegion = routesSource.slice(probeStart, probeEnd);
    expect(probeStart).toBeGreaterThanOrEqual(0);
    expect(probeRegion.indexOf("assertVerifiedManagedExecutableAuthorityAvailable(")).toBeGreaterThanOrEqual(0);
    expect(probeRegion.indexOf("assertVerifiedManagedExecutableAuthorityAvailable(")).toBeLessThan(
      probeRegion.indexOf("adapter.testEnvironment({"),
    );

    const resolveStart = heartbeatSource.indexOf(
      "await resolveExecutionRunAdapterConfig({",
    );
    const executeStart = heartbeatSource.indexOf("adapterResult = await adapter.execute({", resolveStart);
    const runRegion = heartbeatSource.slice(resolveStart, executeStart + 2_000);
    expect(resolveStart).toBeGreaterThanOrEqual(0);
    expect(runRegion).toContain("bindVerifiedManagedExecutableAuthorityToConfig({");
    expect(runRegion.indexOf("bindVerifiedManagedExecutableAuthorityToConfig({")).toBeGreaterThan(
      runRegion.indexOf("applyRunScopedMentionedSkillKeys("),
    );
    expect(runRegion.indexOf("bindVerifiedManagedExecutableAuthorityToConfig({")).toBeLessThan(
      runRegion.indexOf("adapter.getRuntimeCommandSpec?.("),
    );

    expect(claudeSource).toMatch(
      /const command = await consumeVerifiedManagedExecutableAuthority\(\{\s*adapterType: "claude_local",\s*config,\s*\}\);/,
    );
    expect(codexSource).toMatch(
      /const command = await consumeVerifiedManagedExecutableAuthority\(\{\s*adapterType: "codex_local",\s*config,\s*\}\);/,
    );
    expect(claudeSource).not.toContain('asString(config.command, "claude")');
    expect(codexSource).not.toContain('asString(config.command, "codex")');
  });
});
