import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
	artifactRoot,
	describeStackSource,
	discoverModelStack,
	mkRunDir,
	NO_STACK_MESSAGE,
	runDirPrefix,
} from "../modules/discovery.ts";

const dirs: string[] = [];
afterEach(() => {
	while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function project(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "fh-discovery-")));
	dirs.push(dir);
	return dir;
}
function harnessDir(cwd: string): string {
	const dir = join(cwd, ".pi", "fusion-harness");
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("model stack discovery", () => {
	test("no .pi/fusion-harness → undefined (caller refuses or falls back to legacy flags)", () => {
		expect(discoverModelStack(project())).toBeUndefined();
		expect(NO_STACK_MESSAGE).toContain("--fh-config");
		expect(describeStackSource(undefined)).toBe("no model stack");
	});

	test("empty .pi/fusion-harness → undefined", () => {
		const cwd = project();
		harnessDir(cwd);
		expect(discoverModelStack(cwd)).toBeUndefined();
	});

	test("model-stack.yaml is the project default", () => {
		const cwd = project();
		const dir = harnessDir(cwd);
		writeFileSync(join(dir, "model-stack.yaml"), "- name: a\n");
		writeFileSync(join(dir, "model-stack-other.yaml"), "- name: b\n");
		const found = discoverModelStack(cwd);
		expect(found?.source).toBe("default");
		expect(found?.path).toBe(join(dir, "model-stack.yaml"));
		expect(describeStackSource(found)).toContain("project default");
	});

	test("exactly one model-stack-*.yaml is picked when there is no default", () => {
		const cwd = project();
		const dir = harnessDir(cwd);
		writeFileSync(join(dir, "model-stack-fortnox.yaml"), "- name: a\n");
		writeFileSync(join(dir, "worker-contract.md"), "rules\n");
		const found = discoverModelStack(cwd);
		expect(found?.source).toBe("single");
		expect(found?.path).toBe(join(dir, "model-stack-fortnox.yaml"));
	});

	test("several candidates and no default → error naming every candidate", () => {
		const cwd = project();
		const dir = harnessDir(cwd);
		writeFileSync(join(dir, "model-stack-fusion.yaml"), "- name: a\n");
		writeFileSync(join(dir, "model-stack-trio.yaml"), "- name: b\n");
		let message = "";
		try {
			discoverModelStack(cwd);
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		expect(message).toContain("model-stack-fusion.yaml");
		expect(message).toContain("model-stack-trio.yaml");
		expect(message).toContain("--fh-config");
	});

	test("--fh-config wins over a discovered default and skips directory scanning", () => {
		const cwd = project();
		const dir = harnessDir(cwd);
		writeFileSync(join(dir, "model-stack.yaml"), "- name: a\n");
		writeFileSync(join(dir, "model-stack-x.yaml"), "- name: b\n");
		writeFileSync(join(dir, "model-stack-y.yaml"), "- name: c\n");
		const found = discoverModelStack(cwd, "custom/stack.yaml");
		expect(found?.source).toBe("flag");
		expect(found?.path).toBe(join(cwd, "custom", "stack.yaml"));
		expect(describeStackSource(found)).toContain("--fh-config");
	});
});

describe("artifact root", () => {
	const env = {} as NodeJS.ProcessEnv; // never let the developer's own FH_ARTIFACT_ROOT leak in

	test("project with .pi/fusion-harness → runs/ under it, created 0700", () => {
		const cwd = project();
		const dir = harnessDir(cwd);
		const root = artifactRoot(cwd, env);
		expect(root).toBe(join(dir, "runs"));
		expect(statSync(root).isDirectory()).toBe(true);
		expect(statSync(root).mode & 0o777).toBe(0o700);
	});

	test("project without .pi/fusion-harness → /tmp, and nothing is created in the project", () => {
		const cwd = project();
		const root = artifactRoot(cwd, env);
		expect(root).toBe(existsSync("/tmp") ? "/tmp" : tmpdir());
		expect(existsSync(join(cwd, ".pi"))).toBe(false);
	});

	test("FH_ARTIFACT_ROOT overrides both", () => {
		const cwd = project();
		harnessDir(cwd);
		const override = join(cwd, "ci-artifacts");
		const root = artifactRoot(cwd, { FH_ARTIFACT_ROOT: override } as NodeJS.ProcessEnv);
		expect(root).toBe(override);
		expect(statSync(root).isDirectory()).toBe(true);
	});

	test("run dirs carry a sortable timestamp prefix and keep the fusion-harness- name", async () => {
		expect(runDirPrefix(new Date(2026, 8, 16, 7, 5, 9))).toBe("20260916-070509-fusion-harness-");
		const cwd = project();
		harnessDir(cwd);
		const run = await mkRunDir(cwd, env, new Date(2026, 0, 2, 3, 4, 5));
		expect(dirname(run)).toBe(join(cwd, ".pi", "fusion-harness", "runs"));
		expect(basename(run).startsWith("20260102-030405-fusion-harness-")).toBe(true);
		expect(statSync(run).isDirectory()).toBe(true);
	});
});
