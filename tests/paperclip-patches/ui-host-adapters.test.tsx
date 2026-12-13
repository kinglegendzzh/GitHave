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

function splitSelectorList(selectorList: string): string[] {
  const selectors: string[] = [];
  let start = 0;
  let nesting = 0;
  for (let index = 0; index < selectorList.length; index += 1) {
    const character = selectorList[index];
    if (character === "(" || character === "[") nesting += 1;
    else if (character === ")" || character === "]") nesting -= 1;
    else if (character === "," && nesting === 0) {
      selectors.push(selectorList.slice(start, index));
      start = index + 1;
    }
  }
  selectors.push(selectorList.slice(start));
  return selectors;
}

function extractRuleSelectors(cssSource: string): string[] {
  const selectors: string[] = [];
  let boundary = 0;
  for (let index = 0; index < cssSource.length; index += 1) {
    const character = cssSource[index];
    if (character === "{") {
      const prelude = cssSource.slice(boundary, index).trim();
      if (prelude.length > 0 && !prelude.startsWith("@")) {
        selectors.push(...splitSelectorList(prelude));
      }
      boundary = index + 1;
    } else if (character === "}") {
      boundary = index + 1;
    }
  }
  return selectors;
}

async function importHostAdapters(): Promise<Record<string, unknown>> {
  const relativePath = "ui/src/embed-host.ts";
  const target = upstreamPath(relativePath);
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true);
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
}

class FakeClassList {
  readonly values = new Set<string>();

  add(...tokens: string[]): void {
    for (const token of tokens) this.values.add(token);
  }

  remove(...tokens: string[]): void {
    for (const token of tokens) this.values.delete(token);
  }

  contains(token: string): boolean {
    return this.values.has(token);
  }
}

class FakeHostRoot {
  readonly attributes = new Map<string, string>();
  readonly classList = new FakeClassList();
  readonly listeners = new Map<string, Set<(event: { type: string }) => void>>();

  addEventListener(
    type: string,
    listener: (event: { type: string }) => void,
    options?: { signal?: AbortSignal },
  ): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
    options?.signal?.addEventListener(
      "abort",
      () => {
        listeners.delete(listener);
      },
      { once: true },
    );
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ type });
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((total, listeners) => total + listeners.size, 0);
  }
}

type HostAdapter = {
  dispose(): void;
  portalHost: FakeHostRoot;
  setTheme(theme: "dark" | "light"): void;
  transport: object;
};

type CreateHostAdapters = (input: {
  portalRoot: FakeHostRoot;
  root: FakeHostRoot;
  theme: "dark" | "light";
  transport: object;
}) => HostAdapter;

describe("Paperclip embedded host adapters", () => {
  it("injects transport and PortalHost into the embed tree", async () => {
    const hostModule = await importHostAdapters();
    const createEmbeddedHostAdapters = hostModule.createEmbeddedHostAdapters as CreateHostAdapters;
    expect(createEmbeddedHostAdapters).toBeTypeOf("function");

    const transport = Object.freeze({
      openByteStream() {},
      openTerminal() {},
      request() {},
      subscribeLive() {},
      subscribePlugin() {},
    });
    const root = new FakeHostRoot();
    const portalRoot = new FakeHostRoot();
    const adapter = createEmbeddedHostAdapters({ portalRoot, root, theme: "dark", transport });

    expect(adapter.transport).toBe(transport);
    expect(adapter.portalHost).toBe(portalRoot);

    const entrySource = readUpstream("ui/src/embed.tsx");
    const portalSource = readUpstream("ui/src/context/PortalHostContext.tsx");
    const dialogSource = readUpstream("ui/src/components/ui/dialog.tsx");
    expect(entrySource).toContain("createEmbeddedHostAdapters");
    expect(entrySource).toContain("PortalHostProvider");
    expect(entrySource).toContain("portalContainer");
    expect(entrySource).toContain("transport");
    expect(portalSource).toContain("export function PortalHostProvider");
    expect(portalSource).toContain("export function usePortalHost");
    expect(dialogSource).toContain("usePortalHost()");
    expect(dialogSource).toContain("container={portalHost}");

    adapter.dispose();
  });

  it("isolates root theme, portal, transport, and focus/drag listeners across roots", async () => {
    const hostModule = await importHostAdapters();
    const createEmbeddedHostAdapters = hostModule.createEmbeddedHostAdapters as CreateHostAdapters;
    const roots = [new FakeHostRoot(), new FakeHostRoot()];
    const portals = [new FakeHostRoot(), new FakeHostRoot()];
    const transports = [{ id: "transport-a" }, { id: "transport-b" }];

    const first = createEmbeddedHostAdapters({
      portalRoot: portals[0]!,
      root: roots[0]!,
      theme: "dark",
      transport: transports[0]!,
    });
    const second = createEmbeddedHostAdapters({
      portalRoot: portals[1]!,
      root: roots[1]!,
      theme: "light",
      transport: transports[1]!,
    });

    for (const surface of [...roots, ...portals]) {
      expect(surface.classList.contains("githave-paperclip-root")).toBe(true);
    }
    expect(roots[0]?.getAttribute("data-paperclip-theme")).toBe("dark");
    expect(portals[0]?.getAttribute("data-paperclip-theme")).toBe("dark");
    expect(roots[1]?.getAttribute("data-paperclip-theme")).toBe("light");
    expect(portals[1]?.getAttribute("data-paperclip-theme")).toBe("light");
    expect(first.transport).toBe(transports[0]);
    expect(second.transport).toBe(transports[1]);

    roots[0]?.dispatch("focusin");
    roots[0]?.dispatch("dragenter");
    expect(roots[0]?.getAttribute("data-paperclip-focus-within")).toBe("true");
    expect(roots[0]?.getAttribute("data-paperclip-drag-active")).toBe("true");
    expect(roots[1]?.getAttribute("data-paperclip-focus-within")).toBeNull();
    expect(roots[1]?.getAttribute("data-paperclip-drag-active")).toBeNull();

    first.setTheme("light");
    expect(roots[0]?.getAttribute("data-paperclip-theme")).toBe("light");
    expect(portals[0]?.getAttribute("data-paperclip-theme")).toBe("light");
    expect(roots[1]?.getAttribute("data-paperclip-theme")).toBe("light");

    expect(roots[0]?.listenerCount()).toBeGreaterThanOrEqual(5);
    expect(roots[1]?.listenerCount()).toBeGreaterThanOrEqual(5);
    first.dispose();
    first.dispose();
    expect(roots[0]?.listenerCount()).toBe(0);
    expect(roots[1]?.listenerCount()).toBeGreaterThanOrEqual(5);
    expect(roots[0]?.classList.contains("githave-paperclip-root")).toBe(false);
    expect(portals[0]?.classList.contains("githave-paperclip-root")).toBe(false);
    expect(roots[0]?.getAttribute("data-paperclip-theme")).toBeNull();
    expect(roots[1]?.classList.contains("githave-paperclip-root")).toBe(true);

    second.dispose();
    expect(roots[1]?.listenerCount()).toBe(0);
  });

  it("scopes CSS and never reads or mutates documentElement, body, or meta", async () => {
    const hostModule = await importHostAdapters();
    const createEmbeddedHostAdapters = hostModule.createEmbeddedHostAdapters as CreateHostAdapters;
    const root = new FakeHostRoot();
    const portalRoot = new FakeHostRoot();
    const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      get() {
        throw new Error("embedded host adapters must not access document");
      },
    });

    try {
      const adapter = createEmbeddedHostAdapters({
        portalRoot,
        root,
        theme: "dark",
        transport: {},
      });
      adapter.setTheme("light");
      adapter.dispose();
    } finally {
      if (originalDocumentDescriptor) {
        Object.defineProperty(globalThis, "document", originalDocumentDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).document;
      }
    }

    const hostSource = readUpstream("ui/src/embed-host.ts");
    const entrySource = readUpstream("ui/src/embed.tsx");
    const cssSource = readUpstream("ui/src/embed.css");
    expect(`${hostSource}\n${entrySource}`).not.toMatch(
      /document\.documentElement|document\.body|document\.head|querySelector\([^)]*meta|theme-color/,
    );
    expect(entrySource).toContain('import "./embed.css";');

    const selectors = extractRuleSelectors(cssSource)
      .map((selector) => selector.trim())
      .filter(Boolean);
    expect(selectors.length).toBeGreaterThanOrEqual(3);
    for (const selector of selectors) {
      expect(selector, `unscoped embedded selector: ${selector}`).toMatch(
        /^\.githave-paperclip-root(?:\b|\[|\s|:)/,
      );
      expect(selector).not.toMatch(/(?:^|\s)(?:html|body|:root)(?:\b|\s|,)/);
    }
  });
});
