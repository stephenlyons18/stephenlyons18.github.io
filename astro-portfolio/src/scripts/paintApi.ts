import type { Texture } from '../lib/paint/surface';

/**
 * What paint.ts exposes on `window.slPaint` (R93). Types only:
 * site.ts and canvas.ts call these, so importing this file adds no bytes to a bundle.
 */
export interface BoardOpts {
    /** The element to paint on: paint fills it in whole cells from the top left. */
    el: HTMLElement;
    /** localStorage key the board's paint is kept under. */
    key: string;
    /** Keep paint (canvas mode's default) or let it fade, as on the page. */
    keep: boolean;
    onKeep(keep: boolean): void;
    /** The board's grid, on the first measure and after a resize: cols × rows cells of `cell` px. */
    onGrid(cols: number, rows: number, cell: number): void;
    /** A message for the visitor (the page's toast is under the canvas). */
    onStatus(msg: string): void;
    /**
     * The board's view (R100): where its top left is on screen (client px) and its zoom. `el` is
     * transformed by it; paint maps the pointer back through it, so paint lands under the pointer.
     */
    view?(): { x: number; y: number; z: number };
}

export interface PaintApi {
    toggle(on?: boolean): void;
    /** Paint the board instead of the page (null: back to the page). */
    board(opts: BoardOpts | null): void;
    /** The board's surface under the paint (R94): tooth per cell, absorption, run speed. */
    texture(t: Texture | null): void;
    /** Draw the board's paint onto `ctx`, one dither dot as `scale` px. */
    drawPaint(ctx: CanvasRenderingContext2D, scale: number): void;
    /** Wipe the paint of whatever is being painted, and its kept copy. */
    clear(): void;
    /** Undo the last step of whatever is being painted (R98). */
    undo(): void;
    /** The board's view changed (R100): the ring follows the zoom. */
    viewChanged(): void;
}
