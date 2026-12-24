import {InjectionToken, Signal} from '@angular/core';

export type DjvuTheme = 'dark' | 'light';

export interface DjvuOpenOptions {
  /** 1-based page to open the document on. */
  page?: number;
  theme: DjvuTheme;
}

/**
 * Renders a DjVu document inside a host element.
 *
 * The reader component only talks to this interface, so the rendering backend can be swapped
 * without touching routing, progress saving or reading sessions.
 */
export interface DjvuEngine {
  /** Current 1-based page number. */
  readonly page: Signal<number>;
  /** Total page count, or null until the document is open. */
  readonly pageCount: Signal<number | null>;
  /** Zoom factor; 1 shows pages at their physical size. */
  readonly zoom: Signal<number>;

  /** Renders the document into {@code host}. Resolves once the document is open. */
  open(host: HTMLElement, data: ArrayBuffer, options: DjvuOpenOptions): Promise<void>;

  /** Scrolls to a 1-based page, clamped to the document. */
  goToPage(page: number): void;

  zoomIn(): void;

  zoomOut(): void;

  /** Fits pages to the available width, and keeps them fitted when the window is resized. */
  fitWidth(): void;

  setTheme(theme: DjvuTheme): void;

  /** Releases the renderer, its worker and the document. Safe to call more than once. */
  destroy(): void;
}

/** The rendering backend itself could not be loaded, as opposed to a document it cannot open. */
export class DjvuEngineLoadError extends Error {}

export const DJVU_ENGINE = new InjectionToken<DjvuEngine>('DJVU_ENGINE');
