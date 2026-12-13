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

async function importBoardChatPolicy(): Promise<Record<string, unknown>> {
  const relativePath = "server/src/board-chat-policy.ts";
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

type BoardChatPolicy = Readonly<{
  apiEnabled: boolean;
  directClaudeSpawn: boolean;
  permissionPolicy: "disabled" | "standalone-legacy";
  profile: "embedded" | "standalone";
  uiEnabled: boolean;
}>;

describe("Board Chat embedded policy", () => {
  it("issues only a closed disabled embedded policy and preserves standalone behavior", async () => {
    const policyModule = await importBoardChatPolicy();
    const resolveBoardChatPolicy = policyModule.resolveBoardChatPolicy as (
      policy: unknown,
    ) => BoardChatPolicy;
    const assertBoardChatDirectSpawnAllowed =
      policyModule.assertBoardChatDirectSpawnAllowed as (policy: BoardChatPolicy) => void;

    const embedded = resolveBoardChatPolicy(embeddedPolicy);
    expect(embedded).toEqual({
      apiEnabled: false,
      directClaudeSpawn: false,
      permissionPolicy: "disabled",
      profile: "embedded",
      uiEnabled: false,
    });
    expect(Object.isFrozen(embedded)).toBe(true);
    expect(() => assertBoardChatDirectSpawnAllowed(embedded)).toThrowError(
      expect.objectContaining({ code: "BOARD_CHAT_DISABLED" }),
    );

    const standalone = resolveBoardChatPolicy(null);
    expect(standalone).toEqual({
      apiEnabled: true,
      directClaudeSpawn: true,
      permissionPolicy: "standalone-legacy",
      profile: "standalone",
      uiEnabled: true,
    });
    expect(Object.isFrozen(standalone)).toBe(true);
    expect(() => assertBoardChatDirectSpawnAllowed(standalone)).not.toThrow();

    expect(() => resolveBoardChatPolicy(undefined)).toThrowError(
      expect.objectContaining({ code: "INVALID_BOARD_CHAT_POLICY" }),
    );
    expect(() =>
      resolveBoardChatPolicy({
        ...structuredClone(embeddedPolicy),
        boardChat: true,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_BOARD_CHAT_POLICY" }));
    expect(() =>
      resolveBoardChatPolicy({
        ...structuredClone(embeddedPolicy),
        permissions: {
          ...embeddedPolicy.permissions,
          claudeDangerouslySkipPermissions: true,
        },
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_BOARD_CHAT_POLICY" }));
    expect(() =>
      assertBoardChatDirectSpawnAllowed({ ...standalone }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_BOARD_CHAT_POLICY" }));
  });

  it("disables the embedded UI route and action while standalone opts in explicitly", () => {
    const appSource = readUpstream("ui/src/App.tsx");
    const mainSource = readUpstream("ui/src/main.tsx");
    const embedSource = readUpstream("ui/src/embed.tsx");
    const sidebarSource = readUpstream("ui/src/components/Sidebar.tsx");
    const boardChatSource = readUpstream("ui/src/pages/BoardChat.tsx");

    expect(appSource).toContain("boardChatEnabled?: boolean;");
    expect(appSource).toContain("boardChatEnabled = false");
    expect(appSource).toContain("boardRoutes(runtimeUiPlugins, boardChatEnabled)");
    expect(appSource).toMatch(
      /\{boardChatEnabled \? \([\s\S]*?<Route path="board-chat" element=\{<BoardChat \/>\} \/>[\s\S]*?\) : null\}/,
    );
    const standaloneApp = mainSource.match(/<App[\s\S]*?\/>/)?.[0] ?? "";
    expect(standaloneApp).toContain("runtimeUiPlugins");
    expect(standaloneApp).toContain("boardChatEnabled");
    expect(embedSource).not.toContain("boardChatEnabled");

    expect(countMatches(sidebarSource, /to="\/board-chat"/g)).toBe(1);
    const navCondition = sidebarSource.indexOf("conferenceRoomChatEnabled ?");
    const navLink = sidebarSource.indexOf('to="/board-chat"');
    expect(navCondition).toBeGreaterThanOrEqual(0);
    expect(navCondition).toBeLessThan(navLink);
    expect(countMatches(boardChatSource, /fetch\("\/api\/board\/chat\/stream"/g)).toBe(1);
  });

  it("does not register or construct the embedded API route", () => {
    const appSource = readUpstream("server/src/app.ts");
    const indexSource = readUpstream("server/src/index.ts");
    const routeSource = readUpstream("server/src/routes/board-chat.ts");

    expect(appSource).toContain('import { resolveBoardChatPolicy } from "./board-chat-policy.js";');
    expect(appSource).toContain("embeddedPolicy?: GitHaveEmbeddedPolicy | null;");
    expect(appSource).toContain("resolveBoardChatPolicy(opts.embeddedPolicy ?? null)");
    expect(appSource).toMatch(
      /if \(boardChatPolicy\.apiEnabled\) \{\s*api\.use\(boardChatRoutes\(db, \{[\s\S]*?policy: boardChatPolicy,[\s\S]*?\}\)\);\s*\}/,
    );
    expect(indexSource).toContain("embeddedPolicy: config.embeddedPolicy,");

    expect(routeSource).toContain("policy: BoardChatPolicy");
    const disabledCheck = routeSource.indexOf("if (!opts.policy.apiEnabled)");
    const routeRegistration = routeSource.indexOf('router.post("/board/chat/stream"');
    expect(disabledCheck).toBeGreaterThanOrEqual(0);
    expect(disabledCheck).toBeLessThan(routeRegistration);
    expect(routeSource.slice(disabledCheck, routeRegistration)).toContain("return router;");
  });

  it("guards the only direct Claude spawn with the issued standalone policy", () => {
    const routeSource = readUpstream("server/src/routes/board-chat.ts");
    expect(countMatches(routeSource, /spawn\("claude"/g)).toBe(1);
    expect(countMatches(routeSource, /"--dangerously-skip-permissions"/g)).toBe(1);
    expect(countMatches(routeSource, /assertBoardChatDirectSpawnAllowed\(opts\.policy\);/g)).toBe(1);

    const routeRegistration = routeSource.indexOf('router.post("/board/chat/stream"');
    const permissionGuard = routeSource.indexOf("assertBoardChatDirectSpawnAllowed(opts.policy);");
    const directSpawn = routeSource.indexOf('spawn("claude"');
    expect(routeRegistration).toBeGreaterThanOrEqual(0);
    expect(permissionGuard).toBeGreaterThan(routeRegistration);
    expect(permissionGuard).toBeLessThan(directSpawn);
  });
});
