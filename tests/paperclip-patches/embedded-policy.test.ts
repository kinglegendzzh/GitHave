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

function setAtPath(target: Record<string, unknown>, keyPath: string, value: unknown): void {
  const keys = keyPath.split(".");
  let cursor = target;
  for (const key of keys.slice(0, -1)) {
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[keys.at(-1)!] = value;
}

const expectedEmbeddedPolicy = {
  boardChat: false,
  hand: false,
  managedAgentEngines: {
    claude_local: "cli",
    codex_local: "cli",
  },
  permissions: {
    acpxApproveAll: false,
    claudeDangerouslySkipPermissions: false,
    codexDangerouslyBypassApprovalsAndSandbox: false,
  },
  profile: "githave-embedded-v1",
  secretsStrict: true,
  telemetry: false,
  terminalWorkspaceAutoArchive: false,
  terminalWorkspaceAutoCleanup: false,
  unknownUiPlugins: false,
  workspaceBranchReconcileForward: false,
  workspaceDirtyQuarantineRepair: false,
  workspaceStrategy: "git_worktree",
} as const;

describe("GitHave embedded resolved policy", () => {
  it("is closed, safe by default, and asserted before server startup can continue", async () => {
    const policyModule = await importUpstream("server/src/embedded-policy.ts");
    const embeddedPolicy = policyModule.GITHAVE_EMBEDDED_POLICY;
    const resolveEmbeddedPolicy = policyModule.resolveEmbeddedPolicy as (
      env: Record<string, string | undefined>,
    ) => unknown;
    const assertEmbeddedResolvedPolicy = policyModule.assertEmbeddedResolvedPolicy as (
      policy: unknown,
    ) => void;

    expect(embeddedPolicy).toEqual(expectedEmbeddedPolicy);
    expect(resolveEmbeddedPolicy({})).toBeNull();
    expect(
      resolveEmbeddedPolicy({ GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: "githave-embedded-v1" }),
    ).toEqual(expectedEmbeddedPolicy);
    expect(() =>
      resolveEmbeddedPolicy({ GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: "unknown-profile" }),
    ).toThrow(/embedded profile/i);
    expect(() => assertEmbeddedResolvedPolicy(structuredClone(expectedEmbeddedPolicy))).not.toThrow();

    const falseFields = [
      "boardChat",
      "hand",
      "permissions.acpxApproveAll",
      "permissions.claudeDangerouslySkipPermissions",
      "permissions.codexDangerouslyBypassApprovalsAndSandbox",
      "telemetry",
      "terminalWorkspaceAutoArchive",
      "terminalWorkspaceAutoCleanup",
      "unknownUiPlugins",
      "workspaceBranchReconcileForward",
      "workspaceDirtyQuarantineRepair",
    ];
    for (const keyPath of falseFields) {
      const unsafe = structuredClone(expectedEmbeddedPolicy) as unknown as Record<string, unknown>;
      setAtPath(unsafe, keyPath, true);
      expect(() => assertEmbeddedResolvedPolicy(unsafe), keyPath).toThrow(/embedded policy/i);
    }

    const wrongStrategy = structuredClone(expectedEmbeddedPolicy) as unknown as Record<string, unknown>;
    wrongStrategy.workspaceStrategy = "project_primary";
    expect(() => assertEmbeddedResolvedPolicy(wrongStrategy)).toThrow(/embedded policy/i);
    const looseSecrets = structuredClone(expectedEmbeddedPolicy) as unknown as Record<string, unknown>;
    looseSecrets.secretsStrict = false;
    expect(() => assertEmbeddedResolvedPolicy(looseSecrets)).toThrow(/embedded policy/i);
    const expandedAuthority = {
      ...structuredClone(expectedEmbeddedPolicy),
      allowDynamicPlugin: true,
    };
    expect(() => assertEmbeddedResolvedPolicy(expandedAuthority)).toThrow(/embedded policy/i);

    const configSource = readUpstream("server/src/config.ts");
    expect(configSource).toContain("resolveEmbeddedPolicy(process.env)");
    expect(configSource).toContain("assertEmbeddedResolvedPolicy(embeddedPolicy)");
    expect(configSource.indexOf("assertEmbeddedResolvedPolicy(embeddedPolicy)")).toBeLessThan(
      configSource.indexOf("return {"),
    );
  });

  it("keeps Claude, Codex, and ACPX defaults fail-closed", () => {
    const claudeSource = readUpstream("packages/adapters/claude-local/src/server/execute.ts");
    const codexSource = readUpstream("packages/adapters/codex-local/src/server/codex-args.ts");
    const acpxConstants = readUpstream("packages/adapter-utils/src/acpx-engine/constants.ts");

    expect(claudeSource).toContain("asBoolean(config.dangerouslySkipPermissions, false)");
    expect(codexSource).toContain("asBoolean(record.dangerouslyBypassSandbox, false)");
    expect(acpxConstants).toContain('DEFAULT_ACP_ENGINE_PERMISSION_MODE = "deny-all"');
    expect(acpxConstants).not.toContain('DEFAULT_ACP_ENGINE_PERMISSION_MODE = "approve-all"');
  });
});

describe("one-shot inherited Guard secret", () => {
  it("accepts only an inherited control fd, scrubs bootstrap keys, and reads exactly once", async () => {
    const policyModule = await importUpstream("server/src/embedded-policy.ts");
    const consumeInheritedGuardSecret = policyModule.consumeInheritedGuardSecret as (input: {
      env: Record<string, string | undefined>;
      readControlFd: (fd: number) => Uint8Array;
    }) => Uint8Array;

    const forbiddenEnv = {
      GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: "7",
      GITHAVE_PAPERCLIP_GUARD_SECRET: "must-never-be-in-env",
    };
    expect(() =>
      consumeInheritedGuardSecret({
        env: forbiddenEnv,
        readControlFd: () => new Uint8Array(32),
      }),
    ).toThrow(/guard secret/i);
    expect(forbiddenEnv).not.toHaveProperty("GITHAVE_PAPERCLIP_GUARD_SECRET");
    expect(forbiddenEnv).not.toHaveProperty("GITHAVE_PAPERCLIP_GUARD_CONTROL_FD");

    const env: Record<string, string | undefined> = {
      GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: "9",
    };
    const calls: number[] = [];
    const secret = consumeInheritedGuardSecret({
      env,
      readControlFd(fd) {
        calls.push(fd);
        return new Uint8Array(32).fill(0x5a);
      },
    });
    expect(calls).toEqual([9]);
    expect(secret).toEqual(new Uint8Array(32).fill(0x5a));
    expect(env).not.toHaveProperty("GITHAVE_PAPERCLIP_GUARD_CONTROL_FD");
    expect(() => consumeInheritedGuardSecret({ env, readControlFd: () => secret })).toThrow(
      /control fd/i,
    );
    expect(calls).toEqual([9]);

    for (const invalidFd of ["", "0", "2", "7x", "-7", "3.5"]) {
      const invalidEnv = { GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: invalidFd };
      expect(() =>
        consumeInheritedGuardSecret({
          env: invalidEnv,
          readControlFd: () => {
            throw new Error("invalid fd must not be read");
          },
        }),
      ).toThrow(/control fd/i);
      expect(invalidEnv).not.toHaveProperty("GITHAVE_PAPERCLIP_GUARD_CONTROL_FD");
    }
  });
});

describe("descendant process environments", () => {
  it("uses one closed env allocator and removes Guard, installer, host, and unknown canaries", async () => {
    const childEnvModule = await importUpstream("packages/adapter-utils/src/child-env.ts");
    const buildScrubbedChildEnv = childEnvModule.buildScrubbedChildEnv as (
      profile: string,
      overrides?: Record<string, string | undefined>,
      inheritedEnv?: Record<string, string | undefined>,
    ) => Record<string, string>;
    const inherited = {
      HOME: "/safe/home",
      LANG: "C.UTF-8",
      PATH: "/safe/bin",
      GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: "7",
      GITHAVE_PAPERCLIP_GUARD_SECRET: "guard-canary",
      GITHAVE_PAPERCLIP_HOST_GRANT: "host-canary",
      GITHAVE_PAPERCLIP_INSTALL_TOKEN: "install-canary",
      PAPERCLIP_GUARD_SECRET: "alias-canary",
      UNLISTED_CANARY: "unknown-canary",
    };
    for (const profile of ["agent", "board-chat", "core-server-plugin", "terminal"]) {
      expect(buildScrubbedChildEnv(profile, {}, inherited), profile).toEqual({
        HOME: "/safe/home",
        LANG: "C.UTF-8",
        PATH: "/safe/bin",
      });
    }
    expect(() => buildScrubbedChildEnv("unknown", {}, inherited)).toThrow(/child env profile/i);
  });

  it("enumerates every Agent, Board Chat, Core server plugin, and terminal spawn seam", () => {
    const callsites = [
      {
        calls: 1,
        profileCalls: 1,
        profile: "agent",
        source: "packages/adapter-utils/src/server-utils.ts",
      },
      {
        calls: 1,
        profileCalls: 1,
        profile: "agent",
        source: "packages/adapter-utils/src/acpx-engine/execute.ts",
      },
      {
        calls: 1,
        profileCalls: 1,
        profile: "board-chat",
        source: "server/src/routes/board-chat.ts",
      },
      {
        calls: 1,
        profileCalls: 1,
        profile: "core-server-plugin",
        source: "server/src/services/plugin-worker-manager.ts",
      },
      {
        calls: 1,
        profileCalls: 1,
        profile: "core-server-plugin",
        source: "server/src/services/tool-gateway.ts",
      },
      {
        calls: 3,
        profileCalls: 3,
        profile: "core-server-plugin",
        source: "server/src/services/plugin-loader.ts",
      },
      {
        calls: 2,
        profileCalls: 2,
        profile: "terminal",
        source: "server/src/services/workspace-runtime.ts",
      },
    ] as const;

    for (const callsite of callsites) {
      const source = readUpstream(callsite.source);
      const executableSource = source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      const processCalls =
        executableSource.match(/\b(?:spawn|fork|execFileAsync|runExecFileAsync)\s*\(/g) ?? [];
      const profileCalls = source.match(
        new RegExp(`buildScrubbedChildEnv\\(\\"${callsite.profile}\\"`, "g"),
      ) ?? [];
      expect(processCalls.length, `${callsite.source} process callsite drift`).toBe(callsite.calls);
      expect(profileCalls.length, `${callsite.source} scrubbed env wiring`).toBe(
        callsite.profileCalls,
      );
    }
  });
});
