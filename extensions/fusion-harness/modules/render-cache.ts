/**
 * render-cache.ts — width-keyed line caching for the harness's layout components.
 *
 * pi-tui renders the ENTIRE chat tree on every frame — every keystroke, every widget
 * tick, every streamed token (the layout engine's render cache lives for one frame).
 * pi's own Text/Markdown components survive that only because they cache their lines
 * per width. A layout component that rebuilds on every render() re-parses every
 * markdown body it owns on every frame, so a transcript with N harness panels costs N
 * full markdown renders per keystroke — the harness got slower the longer a session
 * ran (measured: ~0.5s per two-column panel per frame; 30 panels → 16s per frame).
 *
 * Every harness layout component extends this, so a panel renders once per width and
 * every later frame at that width is an array lookup. Pure — no pi imports — so the
 * contract is unit-testable without a TUI.
 */
export abstract class CachedLines {
	private cachedWidth?: number;
	private cachedLines?: string[];

	/** The real layout work — called at most once per width until invalidated. */
	protected abstract renderUncached(width: number): string[];

	render(width: number): string[] {
		if (this.cachedLines && this.cachedWidth === width) return this.cachedLines;
		const lines = this.renderUncached(width);
		this.cachedWidth = width;
		this.cachedLines = lines;
		return lines;
	}

	/** pi-tui Component contract: drop the cache (theme change / explicit invalidation) so the next render rebuilds. */
	invalidate(): void {
		this.cachedWidth = undefined;
		this.cachedLines = undefined;
	}
}
