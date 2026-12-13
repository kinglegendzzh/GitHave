import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function upstreamPath(relativePath: string): string {
  return path.join(upstreamRoot, ...relativePath.split("/"));
}

function readUpstream(relativePath: string): string {
  return fs.readFileSync(upstreamPath(relativePath), "utf8");
}

type ParsedSkillImportSource = {
  originalSkillsShUrl: string | null;
  requestedSkillSlug: string | null;
  resolvedSource: string;
  warnings: string[];
};

async function importSkillParser(): Promise<(
  input: string,
) => ParsedSkillImportSource> {
  const target = upstreamPath("server/src/services/company-skills.ts");
  const module = await import(pathToFileURL(target).href) as {
    parseSkillImportSourceInput?: (input: string) => ParsedSkillImportSource;
  };
  expect(module.parseSkillImportSourceInput).toBeTypeOf("function");
  return module.parseSkillImportSourceInput!;
}

let parseSkillImportSource: Awaited<ReturnType<typeof importSkillParser>>;

beforeAll(async () => {
  parseSkillImportSource = await importSkillParser();
}, 30_000);

describe("Paperclip skill import and editable-copy compatibility", () => {
  it("keeps GitHub, URL, local, skills.sh, and npx source parsing", () => {
    expect(parseSkillImportSource("https://github.com/Example/Skills/tree/main/react")).toEqual({
      originalSkillsShUrl: null,
      requestedSkillSlug: null,
      resolvedSource: "https://github.com/example/skills/tree/main/react",
      warnings: [],
    });
    expect(parseSkillImportSource("https://example.test/team/SKILL.md")).toEqual({
      originalSkillsShUrl: null,
      requestedSkillSlug: null,
      resolvedSource: "https://example.test/team/SKILL.md",
      warnings: [],
    });
    expect(parseSkillImportSource("/tmp/company-skills/local-review")).toEqual({
      originalSkillsShUrl: null,
      requestedSkillSlug: null,
      resolvedSource: "/tmp/company-skills/local-review",
      warnings: [],
    });
    expect(parseSkillImportSource("https://skills.sh/vercel-labs/skills/react-best-practices")).toEqual({
      originalSkillsShUrl: "https://skills.sh/vercel-labs/skills/react-best-practices",
      requestedSkillSlug: "react-best-practices",
      resolvedSource: "https://github.com/vercel-labs/skills",
      warnings: [],
    });
    expect(parseSkillImportSource("npx skills add vercel-labs/skills --skill react-best-practices")).toEqual({
      originalSkillsShUrl: null,
      requestedSkillSlug: "react-best-practices",
      resolvedSource: "https://github.com/vercel-labs/skills",
      warnings: [],
    });
  });

  it("retains Store, Studio, import, Fork, and agent-binding surfaces", () => {
    const storeSource = readUpstream("ui/src/pages/CompanySkills.tsx");
    const studioSource = readUpstream("ui/src/pages/SkillStudio.tsx");
    const forkSource = readUpstream("ui/src/components/skill-studio/ForkSkillDialog.tsx");
    const apiSource = readUpstream("ui/src/api/companySkills.ts");

    expect(storeSource).toContain("Skills Store");
    expect(storeSource).toContain("Studio");
    expect(storeSource).toContain("Import from path or URL");
    expect(storeSource).toContain("Paste a local path, GitHub URL");
    expect(storeSource).toContain("Browse skills.sh");
    expect(storeSource).toContain("Search GitHub");
    expect(storeSource).toContain("companySkillsApi.importFromSource");
    expect(studioSource).toContain("ForkSkillDialog");
    expect(forkSource).toContain("companySkillsApi.fork");
    expect(forkSource).toContain("reassignAgentIds");
    expect(apiSource).toContain("/fork-precheck");
    expect(apiSource).toContain("/fork`");
  });

  it("describes npx input as parsed import data, never as command execution", () => {
    const storeSource = readUpstream("ui/src/pages/CompanySkills.tsx");

    expect(storeSource).toMatch(/npx skills add/i);
    expect(storeSource).toMatch(/pars(?:e|es|ed|ing)[\s\S]{0,100}import/i);
    expect(storeSource).toMatch(/never exec(?:ute|utes|uted|uting)/i);
    expect(storeSource).not.toMatch(/run(?:s|ning)? the pasted (?:shell )?command/i);
  });

  it("treats pasted shell metacharacters as inert parser input", () => {
    const sentinel = upstreamPath(".githave-skill-import-shell-sentinel");
    expect(fs.existsSync(sentinel)).toBe(false);

    expect(parseSkillImportSource(
      `npx skills add vercel-labs/skills --skill react-best-practices ; touch ${sentinel}`,
    )).toEqual({
      originalSkillsShUrl: null,
      requestedSkillSlug: "react-best-practices",
      resolvedSource: "https://github.com/vercel-labs/skills",
      warnings: [],
    });
    expect(fs.existsSync(sentinel)).toBe(false);

    const serviceSource = readUpstream("server/src/services/company-skills.ts");
    const routeSource = readUpstream("server/src/routes/company-skills.ts");
    const apiSource = readUpstream("ui/src/api/companySkills.ts");
    expect(serviceSource).not.toMatch(/from ["'](?:node:)?child_process["']/);
    expect(routeSource).not.toMatch(/from ["'](?:node:)?child_process["']/);
    expect(apiSource).toMatch(/importFromSource:[\s\S]*?\{ source \}/);
  });
});
