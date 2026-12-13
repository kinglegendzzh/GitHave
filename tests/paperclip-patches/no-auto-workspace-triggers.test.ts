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

async function importNoAutoWorkspacePolicy(): Promise<Record<string, unknown>> {
  const relativePath = "server/src/no-auto-workspace-policy.ts";
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
}

function countMatches(source: string, pattern: RegExp): number {
  return [...source.matchAll(pattern)].length;
}

const embeddedPolicy = {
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

const automaticTriggers = [
  "run-end",
  "issue-terminal",
  "scheduler-reaper",
  "update-restart",
] as const;

type AutomaticTrigger = typeof automaticTriggers[number];

type NoAutoWorkspacePolicy = Readonly<{
  profile: "embedded" | "standalone";
  triggers: Readonly<Record<AutomaticTrigger, boolean>>;
}>;

type NoAutoPolicyModule = {
  automaticWorkspaceMutationEnabled(
    policy: NoAutoWorkspacePolicy,
    trigger: AutomaticTrigger,
  ): boolean;
  executeAutomaticWorkspaceMutation<T>(
    policy: NoAutoWorkspacePolicy,
    trigger: AutomaticTrigger,
    mutation: () => Promise<T> | T,
  ): Promise<
    | { status: "disabled"; trigger: AutomaticTrigger }
    | { status: "executed"; trigger: AutomaticTrigger; value: T }
  >;
  resolveAutomaticWorkspaceRepairOptions(
    policy: NoAutoWorkspacePolicy,
    requested: {
      enableWorkspaceBranchReconcileForward: boolean;
      enableWorkspaceDirtyQuarantineRepair: boolean;
    },
  ): {
    enableWorkspaceBranchReconcileForward: boolean;
    enableWorkspaceDirtyQuarantineRepair: boolean;
  };
  resolveNoAutoWorkspacePolicy(embeddedPolicy: unknown): NoAutoWorkspacePolicy;
};

describe("embedded no-auto workspace policy", () => {
  it("issues one closed trigger policy and ignores mutable instance-setting requests", async () => {
    const policyModule = await importNoAutoWorkspacePolicy() as unknown as NoAutoPolicyModule;
    const embedded = policyModule.resolveNoAutoWorkspacePolicy(embeddedPolicy);
    expect(embedded).toEqual({
      profile: "embedded",
      triggers: {
        "issue-terminal": false,
        "run-end": false,
        "scheduler-reaper": false,
        "update-restart": false,
      },
    });
    expect(Object.isFrozen(embedded)).toBe(true);
    expect(Object.isFrozen(embedded.triggers)).toBe(true);

    expect(policyModule.resolveAutomaticWorkspaceRepairOptions(embedded, {
      enableWorkspaceBranchReconcileForward: true,
      enableWorkspaceDirtyQuarantineRepair: true,
    })).toEqual({
      enableWorkspaceBranchReconcileForward: false,
      enableWorkspaceDirtyQuarantineRepair: false,
    });

    const standalone = policyModule.resolveNoAutoWorkspacePolicy(null);
    expect(standalone).toEqual({
      profile: "standalone",
      triggers: {
        "issue-terminal": true,
        "run-end": true,
        "scheduler-reaper": true,
        "update-restart": true,
      },
    });
    expect(policyModule.resolveAutomaticWorkspaceRepairOptions(standalone, {
      enableWorkspaceBranchReconcileForward: true,
      enableWorkspaceDirtyQuarantineRepair: false,
    })).toEqual({
      enableWorkspaceBranchReconcileForward: true,
      enableWorkspaceDirtyQuarantineRepair: false,
    });

    expect(() => policyModule.resolveNoAutoWorkspacePolicy(undefined)).toThrowError(
      expect.objectContaining({ code: "INVALID_NO_AUTO_WORKSPACE_POLICY" }),
    );
    expect(() => policyModule.resolveNoAutoWorkspacePolicy({
      ...structuredClone(embeddedPolicy),
      terminalWorkspaceAutoArchive: true,
    })).toThrowError(expect.objectContaining({ code: "INVALID_NO_AUTO_WORKSPACE_POLICY" }));
    expect(() => policyModule.automaticWorkspaceMutationEnabled(
      { ...standalone },
      "run-end",
    )).toThrowError(expect.objectContaining({ code: "INVALID_NO_AUTO_WORKSPACE_POLICY" }));
  });

  it("blocks every destructive sentinel before a trigger can run", async () => {
    const policyModule = await importNoAutoWorkspacePolicy() as unknown as NoAutoPolicyModule;
    const embedded = policyModule.resolveNoAutoWorkspacePolicy(embeddedPolicy);
    const destructiveCalls = {
      archive: 0,
      childProcess: 0,
      commit: 0,
      deleteBranch: 0,
      deleteWorktree: 0,
      merge: 0,
      push: 0,
      rebase: 0,
      reconcile: 0,
    };

    for (const trigger of automaticTriggers) {
      const result = await policyModule.executeAutomaticWorkspaceMutation(
        embedded,
        trigger,
        () => {
          for (const key of Object.keys(destructiveCalls) as Array<keyof typeof destructiveCalls>) {
            destructiveCalls[key] += 1;
          }
          return "must-not-run";
        },
      );
      expect(result).toEqual({ status: "disabled", trigger });
      expect(policyModule.automaticWorkspaceMutationEnabled(embedded, trigger)).toBe(false);
    }
    expect(destructiveCalls).toEqual({
      archive: 0,
      childProcess: 0,
      commit: 0,
      deleteBranch: 0,
      deleteWorktree: 0,
      merge: 0,
      push: 0,
      rebase: 0,
      reconcile: 0,
    });

    const standalone = policyModule.resolveNoAutoWorkspacePolicy(null);
    let standaloneCalls = 0;
    const standaloneResult = await policyModule.executeAutomaticWorkspaceMutation(
      standalone,
      "run-end",
      () => {
        standaloneCalls += 1;
        return "legacy-behavior";
      },
    );
    expect(standaloneResult).toEqual({
      status: "executed",
      trigger: "run-end",
      value: "legacy-behavior",
    });
    expect(standaloneCalls).toBe(1);
  });

  it("gates run-end repair and terminal archive at their mutation boundaries", () => {
    const heartbeatSource = readUpstream("server/src/services/heartbeat.ts");
    const workspaceSource = readUpstream("server/src/services/execution-workspaces.ts");

    expect(heartbeatSource).toContain("resolveAutomaticWorkspaceRepairOptions");
    expect(countMatches(
      heartbeatSource,
      /resolveAutomaticWorkspaceRepairOptions\(noAutoWorkspacePolicy,/g,
    )).toBe(3);
    expect(heartbeatSource).toMatch(
      /executeAutomaticWorkspaceMutation\(\s*noAutoWorkspacePolicy,\s*"run-end",\s*async \(\) => \{[\s\S]*?inspectFinalizeWorkspaceBranch\(\)/,
    );

    expect(workspaceSource).toMatch(
      /sweepTerminalWorkspaces: async \(limit = 50\) => executeAutomaticWorkspaceMutation\(\s*noAutoWorkspacePolicy,\s*"issue-terminal",\s*async \(\) => \{[\s\S]*?\.from\(executionWorkspaces\)/,
    );
    const issueTerminalGate = workspaceSource.indexOf('"issue-terminal"');
    const terminalArchive = workspaceSource.indexOf('status: "archived"', issueTerminalGate);
    const terminalCleanup = workspaceSource.indexOf("cleanupTerminalWorkspace(", issueTerminalGate);
    expect(issueTerminalGate).toBeGreaterThanOrEqual(0);
    expect(issueTerminalGate).toBeLessThan(terminalArchive);
    expect(issueTerminalGate).toBeLessThan(terminalCleanup);
  });

  it("gates scheduler/reaper and update/restart entrypoints instead of trusting defaults", () => {
    const indexSource = readUpstream("server/src/index.ts");

    expect(indexSource).toContain("resolveNoAutoWorkspacePolicy(config.embeddedPolicy)");
    expect(indexSource).toMatch(
      /scheduleTerminalWorkspaceSweep = \(\) => \{[\s\S]*?automaticWorkspaceMutationEnabled\(\s*noAutoWorkspacePolicy,\s*"scheduler-reaper"\s*\)[\s\S]*?sweepTerminalWorkspaces\(\)/,
    );
    expect(indexSource).toMatch(
      /prepareHotRestartShutdown = automaticWorkspaceMutationEnabled\(\s*noAutoWorkspacePolicy,\s*"update-restart"\s*\)[\s\S]*?heartbeat\.prepareHotRestartShutdown[\s\S]*?: async \(\) => null/,
    );
    expect(indexSource).toMatch(
      /automaticWorkspaceMutationEnabled\(\s*noAutoWorkspacePolicy,\s*"update-restart"\s*\)[\s\S]*?heartbeat\.reconcileHotRestartAdoption\(\)/,
    );
  });
});
