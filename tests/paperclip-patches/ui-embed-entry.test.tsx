import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lifecycleRegistrations: Array<(event: unknown) => unknown> = [];
const lifecycleHostFixture = Object.freeze({
  lifecycle: Object.freeze({
    onHostEvent(listener: (event: unknown) => unknown) {
      lifecycleRegistrations.push(listener);
      return Object.freeze(() => undefined);
    },
  }),
});

function upstreamPath(relativePath: string): string {
  return path.join(upstreamRoot, ...relativePath.split("/"));
}

function readUpstream(relativePath: string): string {
  return fs.readFileSync(upstreamPath(relativePath), "utf8");
}

async function importEmbedEntry(): Promise<Record<string, unknown>> {
  const relativePath = "ui/src/embed.tsx";
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  const globalRecord = globalThis as Record<string, unknown>;
  const priorHost = Object.getOwnPropertyDescriptor(globalRecord, "paperclipHost");
  Object.defineProperty(globalRecord, "paperclipHost", {
    configurable: true,
    value: lifecycleHostFixture,
  });
  try {
    const embedModule = (await import(pathToFileURL(target).href)) as Record<string, unknown>;
    expect(lifecycleRegistrations).toHaveLength(1);
    return embedModule;
  } finally {
    if (priorHost) {
      Object.defineProperty(globalRecord, "paperclipHost", priorHost);
    } else {
      delete globalRecord.paperclipHost;
    }
  }
}

describe("Paperclip embedded UI entry", () => {
  it("registers once against the closed lifecycle host and uses MemoryRouter with a source-level EmbeddedLayout", async () => {
    const embedModule = await importEmbedEntry();
    expect(embedModule).toHaveProperty("createEmbeddedMountController");
    expect(embedModule).toHaveProperty("mountPaperclipEmbed");
    expect(lifecycleRegistrations[0]).toEqual(expect.any(Function));

    const entrySource = readUpstream("ui/src/embed.tsx");
    const appSource = readUpstream("ui/src/App.tsx");
    const layoutSource = readUpstream("ui/src/components/EmbeddedLayout.tsx");

    expect(entrySource).toContain("MemoryRouter");
    expect(entrySource).toContain(
      "<App layout={EmbeddedLayout} runtimeUiPlugins={false} />",
    );
    expect(entrySource).toContain("new QueryClient(");
    expect(entrySource).toContain("createRoot:");
    expect(entrySource).not.toMatch(/\bBrowserRouter\b/);
    expect(entrySource).not.toMatch(
      /initPluginBridge|startPerfMeasureReaper|serviceWorker|document\.documentElement|document\.head|PluginLauncherProvider/,
    );

    expect(appSource).toContain("layout: LayoutComponent = Layout");
    expect(appSource).toContain('path=":companyPrefix" element={<LayoutComponent />}');

    expect(layoutSource).toContain("<Outlet />");
    expect(layoutSource).not.toMatch(
      /(?:import|<)(?:Layout|Sidebar|SidebarShell|SidebarAccountMenu|MobileBottomNav|StandaloneBrowserControls)\b/,
    );
  });

  it("creates one QueryClient per mount and disposes each root exactly once", async () => {
    const embedModule = await importEmbedEntry();
    const createEmbeddedMountController = embedModule.createEmbeddedMountController as (input: {
      createQueryClient: () => { clear(): void; id: number };
      createRoot: (container: object) => { render(node: unknown): void; unmount(): void };
      renderTree: (input: {
        initialEntries: readonly string[];
        queryClient: { clear(): void; id: number };
      }) => unknown;
    }) => {
      mount(input: {
        container: object;
        initialEntries: readonly string[];
        runtimePlugins?: unknown;
      }): { dispose(): void };
    };

    const queryClients: Array<{ clear(): void; clearCalls: number; id: number }> = [];
    const roots: Array<{ render(node: unknown): void; renders: unknown[]; unmount(): void; unmountCalls: number }> = [];
    const controller = createEmbeddedMountController({
      createQueryClient() {
        const client = {
          clearCalls: 0,
          id: queryClients.length + 1,
          clear() {
            client.clearCalls += 1;
          },
        };
        queryClients.push(client);
        return client;
      },
      createRoot() {
        const root = {
          renders: [] as unknown[],
          unmountCalls: 0,
          render(node: unknown) {
            root.renders.push(node);
          },
          unmount() {
            root.unmountCalls += 1;
          },
        };
        roots.push(root);
        return root;
      },
      renderTree({ initialEntries, queryClient }) {
        return { initialEntries, queryClientId: queryClient.id };
      },
    });

    const first = controller.mount({
      container: {},
      initialEntries: ["/PAP/issues/PAP-1"],
      runtimePlugins: [],
    });
    const second = controller.mount({
      container: {},
      initialEntries: ["/PAP/agents"],
    });

    expect(queryClients.map(({ id }) => id)).toEqual([1, 2]);
    expect(roots[0]?.renders).toEqual([
      { initialEntries: ["/PAP/issues/PAP-1"], queryClientId: 1 },
    ]);
    expect(roots[1]?.renders).toEqual([
      { initialEntries: ["/PAP/agents"], queryClientId: 2 },
    ]);

    first.dispose();
    first.dispose();
    second.dispose();
    expect(roots.map(({ unmountCalls }) => unmountCalls)).toEqual([1, 1]);
    expect(queryClients.map(({ clearCalls }) => clearCalls)).toEqual([1, 1]);
  });

  it("rejects unknown or dynamic runtime UI plugins before allocating a root", async () => {
    const embedModule = await importEmbedEntry();
    const createEmbeddedMountController = embedModule.createEmbeddedMountController as (input: {
      createQueryClient: () => { clear(): void };
      createRoot: () => { render(node: unknown): void; unmount(): void };
      renderTree: () => unknown;
    }) => {
      mount(input: { container: object; initialEntries: readonly string[]; runtimePlugins?: unknown }): {
        dispose(): void;
      };
    };

    let allocations = 0;
    const controller = createEmbeddedMountController({
      createQueryClient() {
        allocations += 1;
        return { clear() {} };
      },
      createRoot() {
        allocations += 1;
        return { render() {}, unmount() {} };
      },
      renderTree() {
        return null;
      },
    });

    for (const runtimePlugins of [
      [{ id: "unknown-plugin" }],
      () => import("./dynamic-plugin-does-not-exist"),
      { discover: true },
      "latest",
    ]) {
      expect(
        () => controller.mount({ container: {}, initialEntries: ["/PAP"], runtimePlugins }),
        String(runtimePlugins),
      ).toThrowError(
        expect.objectContaining({ code: "EMBEDDED_UI_RUNTIME_PLUGIN_DISABLED" }),
      );
    }
    expect(allocations).toBe(0);

    const accepted = controller.mount({
      container: {},
      initialEntries: ["/PAP"],
      runtimePlugins: [],
    });
    expect(allocations).toBe(2);
    accepted.dispose();
  });
});
