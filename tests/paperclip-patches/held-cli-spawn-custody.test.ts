import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const temporaryRoots: string[] = [];

type AuthorityRegistry = {
  install(authority: Record<string, unknown>): Promise<void>;
  bindConfig(input: {
    adapterType: string;
    config: Record<string, unknown>;
  }): Record<string, unknown>;
  consumeCommand(input: {
    adapterType: string;
    config: Record<string, unknown>;
  }): Promise<string>;
};

type SpawnCustodyRunner = <T>(
  input: Readonly<{
    adapterType: string;
    command: string;
    run: (custodyCommand: string) => Promise<T>;
  }>,
) => Promise<T>;

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function executableFixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "paperclip-held-cli-")));
  temporaryRoots.push(root);
  const executablePath = path.join(root, "codex");
  const verifiedBytes = [
    "#!/bin/sh",
    "if [ \"$1\" = verified ]; then",
    "  printf verified > \"$2\"",
    "fi",
    "exit \"${3:-0}\"",
    "",
  ].join("\n");
  fs.writeFileSync(executablePath, verifiedBytes, { mode: 0o700 });
  const stat = fs.statSync(executablePath, { bigint: true });
  return {
    root,
    executablePath,
    verifiedBytes,
    authority: {
      cliId: "codex",
      canonicalPath: executablePath,
      fileIdentity: {
        platform: process.platform,
        device: stat.dev.toString(),
        inode: stat.ino.toString(),
        size: Number(stat.size),
        mtimeNs: stat.mtimeNs.toString(),
      },
      sha256: sha256(verifiedBytes),
      distribution: {
        packageName: "@openai/codex",
        publisher: "OpenAI",
        registry: "npm",
        provenance: "bundled-runtime:codex@0.145.0",
        artifactDigest: "a".repeat(64),
      },
      exactVersion: "0.145.0",
      versionOutputDigest: "b".repeat(64),
      healthOutputDigest: "c".repeat(64),
      runtimeManifestDigest: "d".repeat(64),
      sourceLockDigest: "e".repeat(64),
      generation: 11,
      expiresAt: 2_000,
    },
  };
}

async function loadAuthorityModule() {
  const target = path.join(
    upstreamRoot,
    "packages/adapter-utils/src/verified-cli-authority.ts",
  );
  expect(fs.existsSync(target), "missing patched authority module").toBe(true);
  const module = await import(pathToFileURL(target).href) as Record<string, unknown>;
  const createRegistry = module.createVerifiedManagedExecutableAuthorityRegistry as
    | ((options: {
        generation: number;
        runtimeManifestDigest: string;
        sourceLockDigest: string;
        now: () => number;
      }) => AuthorityRegistry)
    | undefined;
  const withSpawnCustody = module.withVerifiedManagedExecutableSpawnCustody as
    | SpawnCustodyRunner
    | undefined;
  expect(typeof createRegistry).toBe("function");
  expect(typeof withSpawnCustody).toBe("function");
  return { createRegistry: createRegistry!, withSpawnCustody: withSpawnCustody! };
}

function makeRegistry(
  createRegistry: Awaited<ReturnType<typeof loadAuthorityModule>>["createRegistry"],
  now = 1_000,
) {
  return createRegistry({
    generation: 11,
    runtimeManifestDigest: "d".repeat(64),
    sourceLockDigest: "e".repeat(64),
    now: () => now,
  });
}

async function consume(
  registry: AuthorityRegistry,
  authority: Record<string, unknown>,
  adapterType = "codex_local",
) {
  await registry.install(authority);
  const config = registry.bindConfig({ adapterType, config: { engine: "cli" } });
  const command = await registry.consumeCommand({ adapterType, config });
  return { command, config };
}

function replacementBytes(markerPath: string): string {
  return ["#!/bin/sh", `printf replacement > '${markerPath}'`, "exit 0", ""].join("\n");
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("held verified CLI spawn custody", () => {
  it("executes verified held bytes after the original pathname is replaced", async () => {
    const { createRegistry, withSpawnCustody } = await loadAuthorityModule();
    const fixture = executableFixture();
    const verifiedMarker = path.join(fixture.root, "verified.marker");
    const replacementMarker = path.join(fixture.root, "replacement.marker");
    const registry = makeRegistry(createRegistry);
    const { command } = await consume(registry, fixture.authority);

    fs.renameSync(fixture.executablePath, `${fixture.executablePath}.verified-original`);
    fs.writeFileSync(fixture.executablePath, replacementBytes(replacementMarker), { mode: 0o700 });

    let custodyDirectory = "";
    await withSpawnCustody({
      adapterType: "codex_local",
      command,
      run: async (custodyCommand) => {
        custodyDirectory = path.dirname(custodyCommand);
        const directoryStat = fs.statSync(custodyDirectory);
        const executableStat = fs.lstatSync(custodyCommand);
        expect(directoryStat.mode & 0o777).toBe(0o700);
        expect(executableStat.mode & 0o777).toBe(0o500);
        expect(executableStat.isFile()).toBe(true);
        expect(executableStat.isSymbolicLink()).toBe(false);
        expect(executableStat.nlink).toBe(1);
        expect(sha256(fs.readFileSync(custodyCommand))).toBe(sha256(fixture.verifiedBytes));
        await execFileAsync(custodyCommand, ["verified", verifiedMarker, "0"]);
      },
    });

    expect(fs.readFileSync(verifiedMarker, "utf8")).toBe("verified");
    expect(fs.existsSync(replacementMarker)).toBe(false);
    expect(fs.existsSync(custodyDirectory)).toBe(false);
  });

  it("rejects final identity drift, symlinks, hardlinks, byte swaps, and binding mismatches", async () => {
    const { createRegistry } = await loadAuthorityModule();

    for (const mutate of [
      (fixture: ReturnType<typeof executableFixture>) => {
        fs.writeFileSync(fixture.executablePath, `${fixture.verifiedBytes}# byte swap\n`, { mode: 0o700 });
      },
      (fixture: ReturnType<typeof executableFixture>) => {
        const moved = `${fixture.executablePath}.moved`;
        fs.renameSync(fixture.executablePath, moved);
        fs.symlinkSync(moved, fixture.executablePath);
      },
      (fixture: ReturnType<typeof executableFixture>) => {
        fs.linkSync(fixture.executablePath, `${fixture.executablePath}.hardlink`);
      },
    ]) {
      const fixture = executableFixture();
      const registry = makeRegistry(createRegistry);
      await registry.install(fixture.authority);
      const config = registry.bindConfig({ adapterType: "codex_local", config: { engine: "cli" } });
      mutate(fixture);
      await expect(
        registry.consumeCommand({ adapterType: "codex_local", config }),
      ).rejects.toMatchObject({ code: "GITHAVE_VERIFIED_CLI_EXECUTABLE_DRIFT" });
    }

    for (const [override, now, adapterType, expectedCode] of [
      [{ generation: 10 }, 1_000, "codex_local", "GITHAVE_VERIFIED_CLI_AUTHORITY_BINDING_MISMATCH"],
      [{ expiresAt: 999 }, 1_000, "codex_local", "GITHAVE_VERIFIED_CLI_AUTHORITY_EXPIRED"],
      [{ cliId: "claude" }, 1_000, "codex_local", "GITHAVE_VERIFIED_CLI_AUTHORITY_UNAVAILABLE"],
    ] as const) {
      const fixture = executableFixture();
      const registry = makeRegistry(createRegistry, now);
      await expect(
        consume(registry, { ...fixture.authority, ...override }, adapterType),
      ).rejects.toMatchObject({ code: expectedCode });
    }
  });

  it("is single-use and removes custody after success, spawn error, cancel, and timeout results", async () => {
    const { createRegistry, withSpawnCustody } = await loadAuthorityModule();

    for (const terminal of ["success", "spawn-error", "cancel", "timeout"] as const) {
      const fixture = executableFixture();
      const registry = makeRegistry(createRegistry);
      const { command, config } = await consume(registry, fixture.authority);
      let custodyDirectory = "";

      const execution = withSpawnCustody({
        adapterType: "codex_local",
        command,
        run: async (custodyCommand) => {
          custodyDirectory = path.dirname(custodyCommand);
          if (terminal === "spawn-error") throw Object.assign(new Error("spawn failed"), { code: "ENOENT" });
          await execFileAsync(custodyCommand, ["verified", path.join(fixture.root, `${terminal}.marker`), "0"]);
          return terminal === "timeout"
            ? { timedOut: true, signal: "SIGKILL" }
            : terminal === "cancel"
              ? { timedOut: false, signal: "SIGTERM" }
              : { timedOut: false, signal: null };
        },
      });

      if (terminal === "spawn-error") {
        await expect(execution).rejects.toMatchObject({ code: "ENOENT" });
      } else {
        await expect(execution).resolves.toMatchObject(
          terminal === "timeout"
            ? { timedOut: true, signal: "SIGKILL" }
            : terminal === "cancel"
              ? { timedOut: false, signal: "SIGTERM" }
              : { timedOut: false, signal: null },
        );
      }
      expect(fs.existsSync(custodyDirectory)).toBe(false);
      await expect(
        registry.consumeCommand({ adapterType: "codex_local", config }),
      ).rejects.toMatchObject({ code: "GITHAVE_VERIFIED_CLI_AUTHORITY_UNAVAILABLE" });
      await expect(
        withSpawnCustody({ adapterType: "codex_local", command, run: async () => undefined }),
      ).rejects.toMatchObject({ code: "GITHAVE_VERIFIED_CLI_CUSTODY_UNAVAILABLE" });
    }
  });

  it("routes both locked adapter final spawns through custody without changing standalone ACP", () => {
    const authoritySource = fs.readFileSync(
      path.join(upstreamRoot, "packages/adapter-utils/src/verified-cli-authority.ts"),
      "utf8",
    );
    const executionTargetSource = fs.readFileSync(
      path.join(upstreamRoot, "packages/adapter-utils/src/execution-target.ts"),
      "utf8",
    );
    const claudeSource = fs.readFileSync(
      path.join(upstreamRoot, "packages/adapters/claude-local/src/server/execute.ts"),
      "utf8",
    );
    const codexSource = fs.readFileSync(
      path.join(upstreamRoot, "packages/adapters/codex-local/src/server/execute.ts"),
      "utf8",
    );

    expect(authoritySource).toContain("O_NOFOLLOW");
    expect(authoritySource).toContain("fs.mkdtemp");
    expect(authoritySource).toContain("0o700");
    expect(authoritySource).toContain("0o500");
    expect(authoritySource).toContain("O_EXCL");
    expect(authoritySource).toContain("await custodyHandle.sync()");
    expect(authoritySource).not.toMatch(/process\.env|\bPATH\b|console\.|JSON\.stringify\s*\(\s*authority/);
    expect(executionTargetSource).toContain("withVerifiedManagedExecutableSpawnCustody");
    expect(claudeSource).toContain("runVerifiedManagedExecutableAuthorityProcess");
    expect(codexSource).toContain("runVerifiedManagedExecutableAuthorityProcess");
    expect(claudeSource).not.toMatch(/runAdapterExecutionTargetProcess\(runId, runtimeExecutionTarget, command, args/);
    expect(codexSource).not.toMatch(/runAdapterExecutionTargetProcess\(runId, runtimeExecutionTarget, command, args/);
    expect(claudeSource).toContain("executeClaudeAcp");
  });
});
