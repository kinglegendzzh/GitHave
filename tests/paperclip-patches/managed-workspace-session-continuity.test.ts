import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readUpstream(relativePath: string): string {
  return fs.readFileSync(path.join(upstreamRoot, ...relativePath.split("/")), "utf8");
}

async function importHeartbeat(): Promise<Record<string, unknown>> {
  return import(
    pathToFileURL(path.join(upstreamRoot, "server/src/services/heartbeat.ts")).href
  ) as Promise<Record<string, unknown>>;
}

type FingerprintInput = Readonly<{
  requestedMode: string;
  effectiveMode: string;
  projectPolicy: Record<string, unknown> | null;
  issueSettings: Record<string, unknown> | null;
  issueConfigRevisionAt?: string | null;
  projectConfigRevisionAt?: string | null;
  reusableExecutionWorkspaceConfig?: Record<string, unknown> | null;
  existingExecutionWorkspace?: Record<string, unknown> | null;
}>;

type BuildFingerprintValue = (input: FingerprintInput) => Record<string, unknown>;

const projectPolicy = Object.freeze({
  enabled: true,
  defaultMode: "isolated_workspace",
  allowIssueOverride: false,
  workspaceStrategy: Object.freeze({
    type: "git_worktree",
    baseRef: "HEAD",
    branchTemplate: "task-{{issue.identifier}}",
  }),
});

const firstRunInput: FingerprintInput = Object.freeze({
  requestedMode: "isolated_workspace",
  effectiveMode: "isolated_workspace",
  projectPolicy,
  issueSettings: null,
  issueConfigRevisionAt: "2026-08-18T01:00:00.000Z",
  projectConfigRevisionAt: "2026-08-18T00:00:00.000Z",
  reusableExecutionWorkspaceConfig: null,
  existingExecutionWorkspace: null,
});

const secondRunInput: FingerprintInput = Object.freeze({
  requestedMode: "isolated_workspace",
  effectiveMode: "isolated_workspace",
  projectPolicy,
  issueSettings: Object.freeze({ mode: "isolated_workspace" }),
  issueConfigRevisionAt: "2026-08-18T01:05:00.000Z",
  projectConfigRevisionAt: "2026-08-18T00:00:00.000Z",
  reusableExecutionWorkspaceConfig: Object.freeze({
    workspaceStrategy: Object.freeze({ type: "git_worktree", baseRef: "HEAD" }),
  }),
  existingExecutionWorkspace: Object.freeze({
    id: "workspace-self-persisted",
    mode: "isolated",
    strategyType: "git_worktree",
    projectWorkspaceId: "primary-workspace",
    repoUrl: "opaque-repository",
    baseRef: "HEAD",
    branchName: "task-PMA-1",
    config: Object.freeze({ workspaceStrategy: Object.freeze({ type: "git_worktree" }) }),
  }),
});

describe("managed workspace session continuity", () => {
  it(
    "treats a self-persisted worktree binding as the same effective session configuration",
    async () => {
      const heartbeat = await importHeartbeat();
      const buildValue = heartbeat.buildSessionWorkspaceConfigFingerprintValue as
        | BuildFingerprintValue
        | undefined;
      expect(
        typeof buildValue,
        "P5-H23 RED: heartbeat session workspace fingerprint helper is missing",
      ).toBe("function");

      const first = buildValue!(firstRunInput);
      const second = buildValue!(secondRunInput);
      expect(first).toEqual(second);
      expect(first).toEqual({
        requestedMode: "isolated_workspace",
        effectiveMode: "isolated_workspace",
        projectPolicy,
        issueSettings: { mode: "isolated_workspace" },
      });
      expect(JSON.stringify(first)).not.toContain("workspace-self-persisted");
      expect(JSON.stringify(first)).not.toContain("2026-08-18");
    },
    15_000,
  );

  it("still changes identity for user-controlled workspace semantics", async () => {
    const heartbeat = await importHeartbeat();
    const buildValue = heartbeat.buildSessionWorkspaceConfigFingerprintValue as BuildFingerprintValue;
    expect(typeof buildValue).toBe("function");
    const baseline = buildValue(firstRunInput);
    const variants: FingerprintInput[] = [
      { ...firstRunInput, requestedMode: "shared_workspace", effectiveMode: "shared_workspace" },
      {
        ...firstRunInput,
        projectPolicy: {
          ...projectPolicy,
          workspaceStrategy: { ...projectPolicy.workspaceStrategy, baseRef: "release" },
        },
      },
      {
        ...firstRunInput,
        issueSettings: { workspaceRuntime: { provisionCommand: "locked-provision" } },
      },
      {
        ...firstRunInput,
        issueSettings: {
          networkEgress: { allowFqdns: ["api.example.invalid"], allowCidrs: [] },
        },
      },
      {
        ...firstRunInput,
        issueSettings: { sharedWorkspaceConcurrency: "serialize" },
      },
    ];
    for (const variant of variants) expect(buildValue(variant)).not.toEqual(baseline);
  });

  it("uses the helper only for session freshness and preserves workspace freshness authority", () => {
    const heartbeatSource = readUpstream("server/src/services/heartbeat.ts");
    expect(heartbeatSource).toContain("export function buildSessionWorkspaceConfigFingerprintValue");
    expect(heartbeatSource).toContain(
      "workspaceConfig: buildSessionWorkspaceConfigFingerprintValue({",
    );
    expect(heartbeatSource).toContain("resolveExecutionWorkspaceConfigFreshness({");
    expect(heartbeatSource).toContain("existingWorkspaceMetadata:");
    expect(heartbeatSource).toContain("nextMetadata: latestWorkspaceConfigMetadata");

    const callsiteStart = heartbeatSource.indexOf(
      "workspaceConfig: buildSessionWorkspaceConfigFingerprintValue({",
    );
    const callsiteEnd = heartbeatSource.indexOf("environment:", callsiteStart);
    const callsite = heartbeatSource.slice(callsiteStart, callsiteEnd);
    expect(callsite).not.toMatch(
      /issueConfigRevisionAt|projectConfigRevisionAt|reusableExecutionWorkspaceConfig|existingExecutionWorkspace/,
    );
  });
});
