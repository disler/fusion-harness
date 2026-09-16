/**
 * Project discovery — where the model stack and the run artifacts live when the harness
 * is installed as a pi package (no `-e`, no `--fh-config`, no per-project justfile).
 *
 * Model stack resolution order:
 *   1. `--fh-config <path>`                                  (explicit, always wins)
 *   2. `<cwd>/.pi/fusion-harness/model-stack.yaml`           (the project default)
 *   3. exactly ONE `<cwd>/.pi/fusion-harness/model-stack-*.yaml`
 *   4. several candidates and no default → an error naming them (pass --fh-config)
 *   5. nothing → undefined; the caller decides (legacy flags, or refuse to run)
 *
 * Artifact root: `<cwd>/.pi/fusion-harness/runs/` when the project has a
 * `.pi/fusion-harness/` directory, otherwise `/tmp` (upstream behavior).
 * `FH_ARTIFACT_ROOT` overrides both (CI, tests). The writer lease is NOT an artifact
 * and stays under /tmp — see writer-lease.ts.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const PROJECT_DIR = path.join(".pi", "fusion-harness");
export const DEFAULT_STACK_FILE = "model-stack.yaml";
export const ARTIFACT_ROOT_ENV = "FH_ARTIFACT_ROOT";
export const NO_STACK_MESSAGE =
	"fusion-harness: no model stack: create .pi/fusion-harness/model-stack.yaml or pass --fh-config (legacy two-slot mode: --architect/--builder)";

export type StackSource = "flag" | "default" | "single";

export interface StackDiscovery {
	/** Absolute path to the YAML that was picked. */
	path: string;
	/** How it was picked — shown in /fh-model and the model bar so the origin is never a mystery. */
	source: StackSource;
}

const STACK_CANDIDATE_RE = /^model-stack-.+\.ya?ml$/i;

export function projectDir(cwd: string): string {
	return path.join(path.resolve(cwd), PROJECT_DIR);
}

function isDir(candidate: string): boolean {
	try {
		return fs.statSync(candidate).isDirectory();
	} catch {
		return false;
	}
}

function isFile(candidate: string): boolean {
	try {
		return fs.statSync(candidate).isFile();
	} catch {
		return false;
	}
}

/** Human-readable label for a discovery — `path (default)` etc. */
export function describeStackSource(found: StackDiscovery | undefined): string {
	if (!found) return "no model stack";
	const how = found.source === "flag" ? "--fh-config" : found.source === "default" ? "project default" : "only candidate in .pi/fusion-harness";
	return `${found.path} (${how})`;
}

/**
 * Resolve which model-stack YAML to load. `explicit` is the --fh-config value (empty/undefined
 * when unset). Never reads the YAML itself — loadModelStack does that and reports its own errors.
 */
export function discoverModelStack(cwd: string, explicit?: string): StackDiscovery | undefined {
	const flag = explicit?.trim();
	if (flag) return { path: path.resolve(cwd, flag), source: "flag" };

	const dir = projectDir(cwd);
	if (!isDir(dir)) return undefined;

	const preferred = path.join(dir, DEFAULT_STACK_FILE);
	if (isFile(preferred)) return { path: preferred, source: "default" };

	let entries: string[];
	try {
		entries = fs.readdirSync(dir);
	} catch {
		return undefined;
	}
	const candidates = entries
		.filter((name) => STACK_CANDIDATE_RE.test(name))
		.map((name) => path.join(dir, name))
		.filter(isFile)
		.sort();
	if (candidates.length === 0) return undefined;
	if (candidates.length === 1) return { path: candidates[0], source: "single" };
	throw new Error(
		[
			`fusion-harness: several model stacks in ${dir} and no ${DEFAULT_STACK_FILE}:`,
			...candidates.map((candidate) => `- ${path.basename(candidate)}`),
			`Pick one with --fh-config <path>, or rename one to ${DEFAULT_STACK_FILE}.`,
		].join("\n"),
	);
}

/**
 * Where per-run artifact directories are created for this project. Creates the project
 * `runs/` directory (0700) on demand; never creates `.pi/fusion-harness/` itself — that is
 * the project's opt-in signal.
 */
export function artifactRoot(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
	const override = env[ARTIFACT_ROOT_ENV]?.trim();
	if (override) {
		const root = path.resolve(cwd, override);
		fs.mkdirSync(root, { recursive: true, mode: 0o700 });
		return root;
	}
	const dir = projectDir(cwd);
	if (isDir(dir)) {
		const runs = path.join(dir, "runs");
		fs.mkdirSync(runs, { recursive: true, mode: 0o700 });
		return runs;
	}
	return fs.existsSync("/tmp") ? "/tmp" : os.tmpdir();
}

/** `YYYYMMDD-HHMMSS-fusion-harness-` — run dirs sort chronologically in `ls`. */
export function runDirPrefix(now: Date = new Date()): string {
	const pad = (n: number, width = 2) => String(n).padStart(width, "0");
	const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
	return `${stamp}-fusion-harness-`;
}

/** Create a fresh run directory under the project's artifact root. */
export async function mkRunDir(cwd: string, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<string> {
	return fs.promises.mkdtemp(path.join(artifactRoot(cwd, env), runDirPrefix(now)));
}
