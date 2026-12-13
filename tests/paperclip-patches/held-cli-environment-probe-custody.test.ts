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

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function executableFixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "paperclip-probe-custody-")));
  temporaryRoots.push(root);
  const executablePath = path.join(root, "codex");
  const verifiedBytes = [
    "#!/bin/sh",
    "printf verified > \"$1\"",
    "exit 0",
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
      generation: 12,
      expiresAt: 2_000,
    },
  };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("held verified CLI environment-probe custody", () => {
  it("orders route authority consume, custody runner, and adapter probe with only the custody command", () => {
    const source = fs.readFileSync(path.join(upstreamRoot, "server/src/routes/agents.ts"), "utf8");
    const consumeIndex = source.indexOf(
      "const verifiedProbeCommand = await consumeVerifiedManagedExecutableAuthority({",
    );
    const runnerIndex = source.indexOf(
      "const result = await runVerifiedManagedExecutableAuthorityProcess(",
      consumeIndex,
    );
    const probeIndex = source.indexOf("await adapter.testEnvironment({", runnerIndex);

    expect(consumeIndex).toBeGreaterThan(-1);
    expect(runnerIndex).toBeGreaterThan(consumeIndex);
    expect(probeIndex).toBeGreaterThan(runnerIndex);
    const routeSlice = source.slice(consumeIndex, source.indexOf("const prefixChecks", probeIndex));
    expect(routeSlice).toContain('"claude_local" | "codex_local"');
    expect(routeSlice).toContain("verifiedProbeCommand");
    expect(routeSlice).toContain("async (custodyCommand) =>");
    expect(routeSlice).toContain("config: { ...effectiveAdapterConfig, command: custodyCommand }");
    expect(routeSlice).not.toContain("command: verifiedProbeCommand }");
  });

  it("executes held bytes and releases probe custody after success, failure, and timeout", async () => {
    const authorityModule = await import(
      pathToFileURL(
        path.join(upstreamRoot, "packages/adapter-utils/src/verified-cli-authority.ts"),
      ).href
    ) as Record<string, unknown>;
    const executionTargetModule = await import(
      pathToFileURL(path.join(upstreamRoot, "packages/adapter-utils/src/execution-target.ts")).href
    ) as Record<string, unknown>;
    const createRegistry = authorityModule.createVerifiedManagedExecutableAuthorityRegistry as
      | ((options: Record<string, unknown>) => {
          install(value: unknown): Promise<void>;
          bindConfig(input: Record<string, unknown>): Record<string, unknown>;
          consumeCommand(input: Record<string, unknown>): Promise<string>;
        })
      | undefined;
    const runWithCustody = executionTargetModule.runVerifiedManagedExecutableAuthorityProcess as
      | (<T>(
          adapterType: "codex_local",
          command: string,
          run: (custodyCommand: string) => Promise<T>,
        ) => Promise<T>)
      | undefined;
    expect(typeof createRegistry).toBe("function");
    expect(typeof runWithCustody).toBe("function");

    for (const terminal of ["success", "fail", "timeout"] as const) {
      const fixture = executableFixture();
      const registry = createRegistry!({
        generation: 12,
        runtimeManifestDigest: "d".repeat(64),
        sourceLockDigest: "e".repeat(64),
        now: () => 1_000,
      });
      await registry.install(fixture.authority);
      const config = registry.bindConfig({ adapterType: "codex_local", config: { engine: "cli" } });
      const command = await registry.consumeCommand({ adapterType: "codex_local", config });
      const verifiedMarker = path.join(fixture.root, `${terminal}.verified`);
      const replacementMarker = path.join(fixture.root, `${terminal}.replacement`);
      const heldOriginal = `${fixture.executablePath}.verified-original`;
      fs.renameSync(fixture.executablePath, heldOriginal);
      fs.writeFileSync(
        fixture.executablePath,
        ["#!/bin/sh", `printf replacement > '${replacementMarker}'`, "exit 0", ""].join("\n"),
        { mode: 0o700 },
      );

      let custodyDirectory = "";
      const probe = runWithCustody!("codex_local", command, async (custodyCommand) => {
        custodyDirectory = path.dirname(custodyCommand);
        await execFileAsync(custodyCommand, [verifiedMarker]);
        if (terminal === "fail") throw new Error("probe failed");
        return terminal === "timeout" ? { timedOut: true } : { timedOut: false };
      });
      if (terminal === "fail") await expect(probe).rejects.toThrow("probe failed");
      else await expect(probe).resolves.toEqual({ timedOut: terminal === "timeout" });

      expect(fs.readFileSync(verifiedMarker, "utf8")).toBe("verified");
      expect(fs.existsSync(replacementMarker)).toBe(false);
      expect(fs.existsSync(custodyDirectory)).toBe(false);

      fs.unlinkSync(fixture.executablePath);
      fs.renameSync(heldOriginal, fixture.executablePath);
      await expect(registry.install(fixture.authority)).resolves.toBeUndefined();
    }
  });
});
