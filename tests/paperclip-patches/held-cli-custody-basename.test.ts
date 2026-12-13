import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const temporaryRoots: string[] = [];

type AdapterType = "claude_local" | "codex_local";

type AuthorityRegistry = {
  install(authority: Record<string, unknown>): Promise<void>;
  bindConfig(input: {
    adapterType: AdapterType;
    config: Record<string, unknown>;
  }): Record<string, unknown>;
  consumeCommand(input: {
    adapterType: AdapterType;
    config: Record<string, unknown>;
  }): Promise<string>;
};

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function executableFixture(cliId: "claude" | "codex") {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "paperclip-cli-name-")));
  temporaryRoots.push(root);
  const executablePath = path.join(root, `untrusted-source-name-${cliId}`);
  const bytes = "#!/bin/sh\nexit 0\n";
  fs.writeFileSync(executablePath, bytes, { mode: 0o700 });
  const stat = fs.statSync(executablePath, { bigint: true });
  return {
    executablePath,
    bytes,
    authority: {
      cliId,
      canonicalPath: executablePath,
      fileIdentity: {
        platform: process.platform,
        device: stat.dev.toString(),
        inode: stat.ino.toString(),
        size: Number(stat.size),
        mtimeNs: stat.mtimeNs.toString(),
      },
      sha256: sha256(bytes),
      distribution: {
        packageName: cliId === "codex" ? "@openai/codex" : "@anthropic-ai/claude-code",
        publisher: cliId === "codex" ? "OpenAI" : "Anthropic",
        registry: "locked-fixture",
        provenance: `fixed:${cliId}`,
        artifactDigest: "a".repeat(64),
      },
      exactVersion: cliId === "codex" ? "0.145.0" : "2.1.220",
      versionOutputDigest: "b".repeat(64),
      healthOutputDigest: "c".repeat(64),
      runtimeManifestDigest: "d".repeat(64),
      sourceLockDigest: "e".repeat(64),
      generation: 13,
      expiresAt: 2_000,
    },
  };
}

async function loadAuthorityModule() {
  const target = path.join(upstreamRoot, "packages/adapter-utils/src/verified-cli-authority.ts");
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
    | (<T>(input: Readonly<{
        adapterType: AdapterType;
        command: string;
        run: (custodyCommand: string) => Promise<T>;
      }>) => Promise<T>)
    | undefined;
  expect(typeof createRegistry).toBe("function");
  expect(typeof withSpawnCustody).toBe("function");
  return { createRegistry: createRegistry!, withSpawnCustody: withSpawnCustody! };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("held CLI custody basename", () => {
  it("derives only codex or claude from the closed adapter type and removes custody", async () => {
    const { createRegistry, withSpawnCustody } = await loadAuthorityModule();

    for (const [adapterType, cliId] of [
      ["codex_local", "codex"],
      ["claude_local", "claude"],
    ] as const) {
      const fixture = executableFixture(cliId);
      const registry = createRegistry({
        generation: 13,
        runtimeManifestDigest: "d".repeat(64),
        sourceLockDigest: "e".repeat(64),
        now: () => 1_000,
      });
      await registry.install(fixture.authority);
      const config = registry.bindConfig({ adapterType, config: { engine: "cli" } });
      const command = await registry.consumeCommand({ adapterType, config });
      let custodyDirectory = "";

      await withSpawnCustody({
        adapterType,
        command,
        run: async (custodyCommand) => {
          custodyDirectory = path.dirname(custodyCommand);
          const expectedBasename = `${cliId}${process.platform === "win32" ? ".exe" : ""}`;
          expect(path.basename(custodyCommand)).toBe(expectedBasename);
          expect(path.basename(custodyCommand)).not.toContain("untrusted-source-name");
          const stat = fs.lstatSync(custodyCommand);
          expect(stat.isFile()).toBe(true);
          expect(stat.isSymbolicLink()).toBe(false);
          expect(stat.nlink).toBe(1);
          expect(stat.mode & 0o777).toBe(0o500);
          expect(sha256(fs.readFileSync(custodyCommand))).toBe(sha256(fixture.bytes));
        },
      });

      expect(fs.existsSync(custodyDirectory)).toBe(false);
    }
  });

  it("keeps the basename mapping closed and independent of config, env, PATH, or source path", () => {
    const source = fs.readFileSync(
      path.join(upstreamRoot, "packages/adapter-utils/src/verified-cli-authority.ts"),
      "utf8",
    );
    expect(source).toMatch(/claude_local:\s*["']claude["']/);
    expect(source).toMatch(/codex_local:\s*["']codex["']/);
    expect(source).toContain("ADAPTER_CLI_IDS[adapterType]");
    expect(source).not.toMatch(/basename\s*\(\s*authority\.canonicalPath/);
    expect(source).not.toMatch(/process\.env[^\n]*custody|custody[^\n]*process\.env/i);
  });
});
