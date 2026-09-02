import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CachedLines } from "../modules/render-cache.ts";

class Counting extends CachedLines {
	calls = 0;
	protected renderUncached(width: number): string[] {
		this.calls++;
		return [`w${width}#${this.calls}`];
	}
}

describe("CachedLines", () => {
	test("renders once per width — repeated frames at the same width are lookups", () => {
		const c = new Counting();
		const first = c.render(120);
		expect(c.render(120)).toBe(first);
		expect(c.render(120)).toBe(first);
		expect(c.calls).toBe(1);
	});

	test("a width change (terminal resize) rebuilds", () => {
		const c = new Counting();
		c.render(120);
		expect(c.render(80)).toEqual(["w80#2"]);
		expect(c.calls).toBe(2);
	});

	test("invalidate drops the cache so the next render rebuilds", () => {
		const c = new Counting();
		c.render(120);
		c.invalidate();
		expect(c.render(120)).toEqual(["w120#2"]);
		expect(c.calls).toBe(2);
	});
});

describe("every harness layout component is cached", () => {
	// pi-tui renders the whole chat tree every frame; an uncached layout component re-parses
	// every markdown body it owns per keystroke. Guard the contract at the source level so a
	// new primitive cannot quietly reintroduce the per-frame re-render.
	const tui = readFileSync(join(import.meta.dir, "..", "modules", "tui.ts"), "utf8");
	for (const name of ["TwoCol", "AgentGrid", "FullWidth"]) {
		test(`${name} extends CachedLines`, () => {
			expect(tui).toContain(`export class ${name} extends CachedLines`);
		});
	}
	test("no layout component implements its own uncached render()", () => {
		expect(tui).not.toMatch(/^\s*render\(width: number\): string\[\] \{/m);
	});
});
