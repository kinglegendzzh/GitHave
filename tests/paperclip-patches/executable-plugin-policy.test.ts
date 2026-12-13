import crypto from "node:crypto";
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

async function importExecutablePluginPolicy(): Promise<Record<string, unknown>> {
  const relativePath = "server/src/executable-plugin-policy.ts";
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
}

function sha256(bytes: Uint8Array | string): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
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

type ModuleLock = {
  dependencies: string[];
  moduleId: string;
  sha256: string;
  size: number;
};

type ClosureInput = {
  format: "module-graph-v1" | "single-file-esm-v1";
  loader?: { id: string; sha256: string; version: string };
  modules: ModuleLock[];
};

type CorePluginLock = {
  closure: ClosureInput & { digest: string };
  executionSurface: "server";
  id: string;
  license: { noticeSha256: string; spdx: string };
  provenance: { commit: string; repository: string };
  sbom: { format: "cyclonedx-json-v1"; sha256: string };
  version: string;
};

type ExecutablePluginPolicy = Readonly<{
  autobuildEnabled: boolean;
  corePluginIds: readonly string[];
  discovery: Readonly<{ filesystem: boolean; npm: boolean }>;
  installEnabled: boolean;
  profile: "embedded" | "standalone";
  runtimeUiPlugins: boolean;
  startupLoader: "legacy" | "locked-core-only";
}>;

type PolicyModule = {
  assertExecutablePluginOperationAllowed(
    policy: ExecutablePluginPolicy,
    input: { operation: string; pluginId?: string },
  ): void;
  computeExecutablePluginClosureDigest(input: ClosureInput): string;
  loadCoreExecutablePlugin(input: {
    artifact: { modules: Array<{ bytes: Uint8Array; moduleId: string }> };
    linkModuleGraph(input: {
      loader: { id: string; sha256: string; version: string };
      modules: Array<{ bytes: Uint8Array; dependencies: string[]; moduleId: string }>;
    }): Promise<unknown> | unknown;
    pluginId: string;
    policy: ExecutablePluginPolicy;
    importSingleFile(input: { bytes: Uint8Array; moduleId: string }): Promise<unknown> | unknown;
  }): Promise<unknown>;
  resolveExecutablePluginPolicy(input: {
    coreExecutablePlugins: unknown;
    embeddedPolicy: unknown;
  }): ExecutablePluginPolicy;
};

async function loadPolicyModule(): Promise<PolicyModule> {
  return importExecutablePluginPolicy() as Promise<PolicyModule>;
}

function baseLock(closure: ClosureInput & { digest: string }): CorePluginLock {
  return {
    closure,
    executionSurface: "server",
    id: "core.example",
    license: { noticeSha256: "a".repeat(64), spdx: "MIT" },
    provenance: {
      commit: "6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a",
      repository: "paperclipai/paperclip",
    },
    sbom: { format: "cyclonedx-json-v1", sha256: "b".repeat(64) },
    version: "1.0.0",
  };
}

describe("embedded executable plugin policy", () => {
  it("defaults to an empty executable allowlist while standalone remains unchanged", async () => {
    const policyModule = await loadPolicyModule();
    const embedded = policyModule.resolveExecutablePluginPolicy({
      coreExecutablePlugins: [],
      embeddedPolicy,
    });
    expect(embedded).toEqual({
      autobuildEnabled: false,
      corePluginIds: [],
      discovery: { filesystem: false, npm: false },
      installEnabled: false,
      profile: "embedded",
      runtimeUiPlugins: false,
      startupLoader: "locked-core-only",
    });
    expect(Object.isFrozen(embedded)).toBe(true);
    expect(Object.isFrozen(embedded.discovery)).toBe(true);
    expect(Object.isFrozen(embedded.corePluginIds)).toBe(true);

    for (const operation of [
      "startup-load",
      "filesystem-discovery",
      "npm-discovery",
      "local-install",
      "npm-install",
      "autobuild",
      "manifest-import",
    ]) {
      expect(() =>
        policyModule.assertExecutablePluginOperationAllowed(embedded, {
          operation,
          pluginId: "unknown.plugin",
        }),
      ).toThrowError(expect.objectContaining({ code: "EXECUTABLE_PLUGIN_DISABLED" }));
    }

    const standalone = policyModule.resolveExecutablePluginPolicy({
      coreExecutablePlugins: [],
      embeddedPolicy: null,
    });
    expect(standalone).toEqual({
      autobuildEnabled: true,
      corePluginIds: [],
      discovery: { filesystem: true, npm: true },
      installEnabled: true,
      profile: "standalone",
      runtimeUiPlugins: true,
      startupLoader: "legacy",
    });
    expect(() =>
      policyModule.assertExecutablePluginOperationAllowed(standalone, {
        operation: "npm-install",
        pluginId: "legacy.plugin",
      }),
    ).not.toThrow();

    expect(() =>
      policyModule.resolveExecutablePluginPolicy({
        coreExecutablePlugins: [],
        embeddedPolicy: undefined,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_EXECUTABLE_PLUGIN_POLICY" }));
    expect(() =>
      policyModule.resolveExecutablePluginPolicy({
        coreExecutablePlugins: [{ ...baseLock({ digest: "c".repeat(64), format: "single-file-esm-v1", modules: [] }), extra: true }],
        embeddedPolicy,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_EXECUTABLE_PLUGIN_LOCK" }));
  });

  it("verifies a self-contained single-file module using the same bytes before import", async () => {
    const policyModule = await loadPolicyModule();
    const bytes = new TextEncoder().encode("export const value = 1;\n");
    const modules: ModuleLock[] = [{
      dependencies: [],
      moduleId: "index.mjs",
      sha256: sha256(bytes),
      size: bytes.byteLength,
    }];
    const closure: ClosureInput = { format: "single-file-esm-v1", modules };
    const lock = baseLock({
      ...closure,
      digest: policyModule.computeExecutablePluginClosureDigest(closure),
    });
    const policy = policyModule.resolveExecutablePluginPolicy({
      coreExecutablePlugins: [lock],
      embeddedPolicy,
    });
    expect(policy.corePluginIds).toEqual(["core.example"]);

    let imported = 0;
    const result = await policyModule.loadCoreExecutablePlugin({
      artifact: { modules: [{ bytes, moduleId: "index.mjs" }] },
      importSingleFile(input) {
        imported += 1;
        expect(input.moduleId).toBe("index.mjs");
        expect(input.bytes).toBe(bytes);
        return { value: 1 };
      },
      linkModuleGraph() {
        throw new Error("single-file closure must not use the graph linker");
      },
      pluginId: "core.example",
      policy,
    });
    expect(result).toEqual({ value: 1 });
    expect(imported).toBe(1);

    for (const unsafeSource of [
      'import react from "react"; export default react;',
      'import "./dep.mjs"; export const value = 1;',
      'export const value = import("./dep.mjs");',
      'export const value = require("node:fs");',
      'export const native = "addon.node";',
      'export const wasm = "module.wasm";',
    ]) {
      const unsafeBytes = new TextEncoder().encode(unsafeSource);
      const unsafeModules: ModuleLock[] = [{
        dependencies: [],
        moduleId: "index.mjs",
        sha256: sha256(unsafeBytes),
        size: unsafeBytes.byteLength,
      }];
      const unsafeClosure: ClosureInput = {
        format: "single-file-esm-v1",
        modules: unsafeModules,
      };
      const unsafePolicy = policyModule.resolveExecutablePluginPolicy({
        coreExecutablePlugins: [baseLock({
          ...unsafeClosure,
          digest: policyModule.computeExecutablePluginClosureDigest(unsafeClosure),
        })],
        embeddedPolicy,
      });
      let importCalls = 0;
      await expect(
        policyModule.loadCoreExecutablePlugin({
          artifact: { modules: [{ bytes: unsafeBytes, moduleId: "index.mjs" }] },
          importSingleFile() {
            importCalls += 1;
          },
          linkModuleGraph() {
            throw new Error("unexpected graph linker");
          },
          pluginId: "core.example",
          policy: unsafePolicy,
        }),
      ).rejects.toMatchObject({ code: "UNSAFE_EXECUTABLE_PLUGIN_MODULE" });
      expect(importCalls, unsafeSource).toBe(0);
    }
  });

  it("verifies every module, edge, closure digest, and locked linker before graph linking", async () => {
    const policyModule = await loadPolicyModule();
    const entryBytes = new TextEncoder().encode('import { value } from "./dep.mjs"; export { value };\n');
    const dependencyBytes = new TextEncoder().encode("export const value = 2;\n");
    const loader = {
      id: "githave-content-addressed-esm-v1",
      sha256: "d".repeat(64),
      version: "1.0.0",
    };
    const modules: ModuleLock[] = [
      {
        dependencies: ["dep.mjs"],
        moduleId: "index.mjs",
        sha256: sha256(entryBytes),
        size: entryBytes.byteLength,
      },
      {
        dependencies: [],
        moduleId: "dep.mjs",
        sha256: sha256(dependencyBytes),
        size: dependencyBytes.byteLength,
      },
    ];
    const closure: ClosureInput = { format: "module-graph-v1", loader, modules };
    const policy = policyModule.resolveExecutablePluginPolicy({
      coreExecutablePlugins: [baseLock({
        ...closure,
        digest: policyModule.computeExecutablePluginClosureDigest(closure),
      })],
      embeddedPolicy,
    });

    let links = 0;
    const result = await policyModule.loadCoreExecutablePlugin({
      artifact: {
        modules: [
          { bytes: entryBytes, moduleId: "index.mjs" },
          { bytes: dependencyBytes, moduleId: "dep.mjs" },
        ],
      },
      importSingleFile() {
        throw new Error("module graph must not use single-file import");
      },
      linkModuleGraph(input) {
        links += 1;
        expect(input.loader).toEqual(loader);
        expect(input.modules.map((module) => module.moduleId)).toEqual(["index.mjs", "dep.mjs"]);
        expect(input.modules[0]?.bytes).toBe(entryBytes);
        expect(input.modules[1]?.bytes).toBe(dependencyBytes);
        return { linked: true };
      },
      pluginId: "core.example",
      policy,
    });
    expect(result).toEqual({ linked: true });
    expect(links).toBe(1);

    const invalidArtifacts = [
      [{ bytes: entryBytes, moduleId: "index.mjs" }],
      [
        { bytes: entryBytes, moduleId: "index.mjs" },
        { bytes: dependencyBytes, moduleId: "dep.mjs" },
        { bytes: new Uint8Array(), moduleId: "extra.mjs" },
      ],
      [
        { bytes: new TextEncoder().encode('import "./other.mjs";'), moduleId: "index.mjs" },
        { bytes: dependencyBytes, moduleId: "dep.mjs" },
      ],
    ];
    for (const artifactModules of invalidArtifacts) {
      let invalidLinks = 0;
      await expect(
        policyModule.loadCoreExecutablePlugin({
          artifact: { modules: artifactModules },
          importSingleFile() {
            throw new Error("unexpected single-file import");
          },
          linkModuleGraph() {
            invalidLinks += 1;
          },
          pluginId: "core.example",
          policy,
        }),
      ).rejects.toMatchObject({ code: "EXECUTABLE_PLUGIN_CLOSURE_MISMATCH" });
      expect(invalidLinks).toBe(0);
    }
  });

  it("guards every embedded UI, discovery, install, autobuild, manifest, and startup callsite", () => {
    const appSource = readUpstream("server/src/app.ts");
    const loaderSource = readUpstream("server/src/services/plugin-loader.ts");
    const routeSource = readUpstream("server/src/routes/plugins.ts");
    const slotsSource = readUpstream("ui/src/plugins/slots.tsx");
    const runtimeLoaderSource = readUpstream("ui/src/plugins/runtime-loader.ts");
    const mainSource = readUpstream("ui/src/main.tsx");
    const embedSource = readUpstream("ui/src/embed.tsx");

    expect(slotsSource).not.toMatch(/import\(\/\* @vite-ignore \*\//);
    expect(slotsSource).not.toContain("buildPluginUiUrl");
    expect(runtimeLoaderSource).toContain("export async function loadRuntimeUiPluginModule");
    expect(runtimeLoaderSource).toMatch(/import\(\/\* @vite-ignore \*\//);
    expect(mainSource).toContain('import { loadRuntimeUiPluginModule } from "./plugins/runtime-loader";');
    expect(mainSource).toContain("runtimeUiPluginLoader={loadRuntimeUiPluginModule}");
    expect(embedSource).not.toContain("runtime-loader");
    expect(embedSource).not.toContain("runtimeUiPluginLoader");

    expect(appSource).toContain("resolveExecutablePluginPolicy({");
    expect(appSource).toContain("coreExecutablePlugins: []");
    expect(appSource).toContain("enableLocalFilesystem: executablePluginPolicy.discovery.filesystem");
    expect(appSource).toContain("enableNpmDiscovery: executablePluginPolicy.discovery.npm");
    expect(appSource).toContain("executablePluginPolicy,");

    for (const operation of [
      "startup-load",
      "filesystem-discovery",
      "npm-discovery",
      "local-install",
      "npm-install",
      "autobuild",
      "manifest-import",
    ]) {
      expect(loaderSource, operation).toContain(`operation: "${operation}"`);
    }
    const manifestFunction = loaderSource.indexOf("async function loadManifestFromPath(");
    const manifestGuard = loaderSource.indexOf('operation: "manifest-import"', manifestFunction);
    const manifestImport = loaderSource.indexOf("await import(manifestUrl.href)", manifestFunction);
    expect(manifestFunction).toBeGreaterThanOrEqual(0);
    expect(manifestGuard).toBeGreaterThan(manifestFunction);
    expect(manifestGuard).toBeLessThan(manifestImport);

    const fetchFunction = loaderSource.indexOf("async function fetchAndValidate(");
    const localInstallGuard = loaderSource.indexOf('operation: "local-install"', fetchFunction);
    const npmInstallGuard = loaderSource.indexOf('operation: "npm-install"', fetchFunction);
    const autobuildCall = loaderSource.indexOf("ensureLocalPluginBuilt(", fetchFunction);
    const npmInstallCall = loaderSource.indexOf("await execFileAsync(", fetchFunction);
    expect(localInstallGuard).toBeGreaterThan(fetchFunction);
    expect(localInstallGuard).toBeLessThan(autobuildCall);
    expect(npmInstallGuard).toBeGreaterThan(fetchFunction);
    expect(npmInstallGuard).toBeLessThan(npmInstallCall);

    expect(routeSource).toContain("executablePluginPolicy: ExecutablePluginPolicy");
    expect(routeSource).toMatch(
      /if \(executablePluginPolicy\.installEnabled\) \{\s*router\.post\("\/plugins\/install"/,
    );
  });
});
