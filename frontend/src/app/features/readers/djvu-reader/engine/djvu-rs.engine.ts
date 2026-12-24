import {Injectable, signal} from '@angular/core';
import {DjvuEngine, DjvuOpenOptions, DjvuTheme} from './djvu-engine';
import {DjvuPageImage, DjvuPageInfo} from './djvu-protocol';
import {DjvuWorkerClient} from './djvu-worker-client';
import {fitWidthZoom, PAGE_GAP, PageLayout} from './page-layout';
import {createTextLayer, scaleTextLayer} from './text-layer';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.2;
/** Pages open fitted to the width, but not blown up beyond this on wide screens. */
const MAX_INITIAL_ZOOM = 1.25;

/** iOS refuses canvases above 16.7 million pixels. */
const MAX_CANVAS_PIXELS = 16_000_000;

/** The page crossing this fraction of the viewport height is the current one. */
const CURRENT_PAGE_LINE = 1 / 3;

type ZoomMode = 'initial' | 'fit-width' | 'manual';

/** The elements of a page on or near the screen. */
interface PageView {
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Width last requested for the canvas, in device pixels; 0 before the first render. */
  renderedWidth: number;
  text: HTMLElement | null;
}

/** {@link DjvuEngine} that decodes with djvu-rs and shows the pages as one scrollable column. */
@Injectable()
export class DjvuRsEngine implements DjvuEngine {
  private readonly pageSignal = signal(1);
  private readonly pageCountSignal = signal<number | null>(null);
  private readonly zoomSignal = signal(1);
  readonly page = this.pageSignal.asReadonly();
  readonly pageCount = this.pageCountSignal.asReadonly();
  readonly zoom = this.zoomSignal.asReadonly();

  private readonly viewport = document.createElement('div');
  private readonly content = document.createElement('div');
  private readonly views = new Map<number, PageView>();
  private readonly resizeObserver = new ResizeObserver(() => this.onResize());

  private client: DjvuWorkerClient | null = null;
  private pages: DjvuPageInfo[] = [];
  private layout = new PageLayout([], 1, 0);
  private zoomMode: ZoomMode = 'initial';
  /** Scroll position set by the engine itself; the current page is already known there. */
  private settledScrollTop = 0;
  private viewportWidth = 0;
  private working = false;
  private destroyed = false;

  async open(host: HTMLElement, data: ArrayBuffer, options: DjvuOpenOptions): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const client = new DjvuWorkerClient();
    this.client = client;
    try {
      this.pages = await client.open(data);
    } catch (err) {
      if (this.isDestroyed()) {
        return;
      }
      throw err;
    }
    if (this.isDestroyed()) {
      return;
    }
    if (this.pages.length === 0) {
      throw new Error('The document has no pages');
    }

    this.viewport.className = 'djvu-viewport';
    this.viewport.tabIndex = 0;
    this.content.className = 'djvu-content';
    this.setTheme(options.theme);
    this.viewport.append(this.content);
    host.append(this.viewport);
    this.viewport.addEventListener('scroll', () => this.onScroll(), {passive: true});
    this.viewport.addEventListener('wheel', event => this.onWheel(event), {passive: false});
    this.viewport.addEventListener('keydown', event => this.onKeydown(event));

    this.pageCountSignal.set(this.pages.length);
    this.viewportWidth = this.viewport.clientWidth;
    this.zoomSignal.set(this.fittedZoom());
    this.relayout();
    this.goToPage(options.page ?? 1);
    this.resizeObserver.observe(this.viewport);
    // So the keyboard scrolls the document right away
    this.viewport.focus({preventScroll: true});
  }

  goToPage(page: number): void {
    if (this.pages.length === 0) {
      return;
    }
    const target = Math.min(this.pages.length, Math.max(1, Math.trunc(page) || 1));
    // Before scrolling, which starts decoding from the current page outwards
    this.pageSignal.set(target);
    this.scrollTo(this.layout.boxes[target - 1].top - PAGE_GAP);
  }

  zoomIn(): void {
    this.setZoom(this.zoom() * ZOOM_STEP);
  }

  zoomOut(): void {
    this.setZoom(this.zoom() / ZOOM_STEP);
  }

  fitWidth(): void {
    if (this.pages.length === 0) {
      return;
    }
    this.zoomMode = 'fit-width';
    this.applyZoom(this.fittedZoom());
  }

  setTheme(theme: DjvuTheme): void {
    this.viewport.dataset['theme'] = theme;
  }

  destroy(): void {
    this.destroyed = true;
    this.client?.destroy();
    this.client = null;
    this.resizeObserver.disconnect();
    [...this.views.keys()].forEach(index => this.removeView(index));
    this.viewport.remove();
  }

  /** A method, because the flag can change while {@link open} waits for the worker. */
  private isDestroyed(): boolean {
    return this.destroyed;
  }

  private setZoom(zoom: number, anchorX?: number, anchorY?: number): void {
    if (this.pages.length === 0) {
      return;
    }
    this.zoomMode = 'manual';
    this.applyZoom(zoom, anchorX, anchorY);
  }

  /** Changes the zoom, keeping the point at the anchor (by default the viewport centre) in place. */
  private applyZoom(
    zoom: number, anchorX = this.viewport.clientWidth / 2, anchorY = this.viewport.clientHeight / 2
  ): void {
    const {scrollLeft, scrollTop} = this.viewport;
    const index = this.layout.pageAt(scrollTop + anchorY);
    const before = this.layout.boxes[index];
    const x = (scrollLeft + anchorX - before.left) / before.width;
    const y = (scrollTop + anchorY - before.top) / before.height;

    this.zoomSignal.set(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)));
    this.relayout();
    const after = this.layout.boxes[index];
    this.scrollTo(after.top + y * after.height - anchorY, after.left + x * after.width - anchorX);
  }

  private fittedZoom(): number {
    const zoom = fitWidthZoom(this.pages, this.viewport.clientWidth);
    return Math.max(MIN_ZOOM, Math.min(zoom, this.zoomMode === 'initial' ? MAX_INITIAL_ZOOM : MAX_ZOOM));
  }

  private relayout(): void {
    this.layout = new PageLayout(this.pages, this.zoom(), this.viewport.clientWidth);
    this.content.style.width = `${this.layout.width}px`;
    this.content.style.height = `${this.layout.height}px`;
    this.views.forEach((view, index) => this.placeView(view, index));
  }

  private scrollTo(top: number, left = (this.layout.width - this.viewport.clientWidth) / 2): void {
    this.viewport.scrollTop = top;
    this.viewport.scrollLeft = left;
    // Read back: the browser rounds and clamps it
    this.settledScrollTop = this.viewport.scrollTop;
    this.updateViews();
  }

  private onScroll(): void {
    const {scrollTop, clientHeight, scrollHeight} = this.viewport;
    if (Math.abs(scrollTop - this.settledScrollTop) >= 1) {
      this.settledScrollTop = scrollTop;
      const atEnd = scrollTop + clientHeight >= scrollHeight - 1;
      this.pageSignal.set(atEnd
        ? this.pages.length
        : this.layout.pageAt(scrollTop + clientHeight * CURRENT_PAGE_LINE) + 1);
    }
    this.updateViews();
  }

  private onResize(): void {
    // The height does not affect the layout, only how many pages are visible
    if (this.viewport.clientWidth === this.viewportWidth) {
      this.updateViews();
      return;
    }
    this.viewportWidth = this.viewport.clientWidth;
    this.applyZoom(this.zoomMode === 'manual' ? this.zoom() : this.fittedZoom());
  }

  /** Ctrl+wheel, which is also what browsers send for a trackpad pinch. */
  private onWheel(event: WheelEvent): void {
    if (!event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const bounds = this.viewport.getBoundingClientRect();
    const delta = Math.max(-50, Math.min(50, event.deltaY));
    this.setZoom(this.zoom() * Math.exp(-delta / 200), event.clientX - bounds.left, event.clientY - bounds.top);
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    // On a page wider than the screen, the arrow keys scroll sideways instead
    const scrollsSideways = this.layout.boxes[this.page() - 1].width > this.viewport.clientWidth;
    if (event.key === '+' || event.key === '=') {
      this.zoomIn();
    } else if (event.key === '-') {
      this.zoomOut();
    } else if (event.key === 'ArrowLeft' && !scrollsSideways) {
      this.goToPage(this.page() - 1);
    } else if (event.key === 'ArrowRight' && !scrollsSideways) {
      this.goToPage(this.page() + 1);
    } else {
      return;
    }
    event.preventDefault();
  }

  /** Keeps elements only for the pages on screen and up to one screen away. */
  private updateViews(): void {
    if (this.destroyed) {
      return;
    }
    const {scrollTop, clientHeight} = this.viewport;
    const first = this.layout.pageAt(scrollTop - clientHeight);
    const last = this.layout.pageAt(scrollTop + 2 * clientHeight);
    for (const index of this.views.keys()) {
      if (index < first || index > last) {
        this.removeView(index);
      }
    }
    for (let index = first; index <= last; index++) {
      if (!this.views.has(index)) {
        this.addView(index);
      }
    }
    void this.work();
  }

  private addView(index: number): void {
    const element = document.createElement('div');
    element.className = 'djvu-page';
    element.dataset['page'] = String(index + 1);
    const canvas = document.createElement('canvas');
    // Until the first render; a canvas is 300x150 by default
    canvas.width = 0;
    element.append(canvas);
    const view: PageView = {element, canvas, renderedWidth: 0, text: null};
    this.views.set(index, view);
    this.placeView(view, index);

    // Document order decides what a selection across pages contains
    const following = [...this.views.keys()].filter(other => other > index);
    const next = following.length > 0 ? this.views.get(Math.min(...following)) : undefined;
    this.content.insertBefore(element, next?.element ?? null);
  }

  private removeView(index: number): void {
    const view = this.views.get(index);
    if (view) {
      // Safari frees canvas memory late unless the canvas is emptied
      view.canvas.width = 0;
      view.element.remove();
      this.views.delete(index);
    }
  }

  private placeView(view: PageView, index: number): void {
    const box = this.layout.boxes[index];
    view.element.style.transform = `translate(${box.left}px, ${box.top}px)`;
    view.element.style.width = `${box.width}px`;
    view.element.style.height = `${box.height}px`;
    if (view.text) {
      scaleTextLayer(view.text, this.pages[index], box.width);
    }
  }

  /** Width to render a page at: sharp on this screen, but not beyond the scan or the canvas limit. */
  private targetWidth(index: number): number {
    const box = this.layout.boxes[index];
    const limit = Math.sqrt(MAX_CANVAS_PIXELS * box.width / box.height);
    return Math.max(1, Math.floor(Math.min(box.width * window.devicePixelRatio, this.pages[index].width, limit)));
  }

  /**
   * Renders what is missing, one page at a time and the closest to the current page first. Choosing
   * again after each page means that pages scrolled past in the meantime are never decoded.
   */
  private async work(): Promise<void> {
    if (this.working) {
      return;
    }
    this.working = true;
    try {
      while (this.client) {
        const current = this.page() - 1;
        const views = [...this.views].sort(([a], [b]) => Math.abs(a - current) - Math.abs(b - current));
        const unrendered = views.find(([index, view]) => view.renderedWidth !== this.targetWidth(index));
        const withoutText = views.find(([, view]) => !view.text);
        if (unrendered) {
          await this.renderPage(this.client, ...unrendered);
        } else if (withoutText) {
          await this.addText(this.client, ...withoutText);
        } else {
          return;
        }
      }
    } finally {
      this.working = false;
    }
  }

  private async renderPage(client: DjvuWorkerClient, index: number, view: PageView): Promise<void> {
    const width = this.targetWidth(index);
    // Set before the result is known, so a broken page is not retried forever
    view.renderedWidth = width;
    try {
      const image = await client.render(index, width);
      if (image && this.views.get(index) === view) {
        this.draw(view.canvas, image);
      }
    } catch (err) {
      this.reportPageError(index, err);
    }
  }

  private draw(canvas: HTMLCanvasElement, image: DjvuPageImage): void {
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')?.putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0);
  }

  private async addText(client: DjvuWorkerClient, index: number, view: PageView): Promise<void> {
    const page = this.pages[index];
    view.text = createTextLayer(page, []);
    try {
      const zones = await client.text(index);
      if (this.views.get(index) === view) {
        view.text = createTextLayer(page, zones);
        scaleTextLayer(view.text, page, this.layout.boxes[index].width);
        view.element.append(view.text);
      }
    } catch (err) {
      this.reportPageError(index, err);
    }
  }

  private reportPageError(index: number, err: unknown): void {
    if (!this.destroyed) {
      console.error(`[DjVu Reader] Failed to decode page ${index + 1}`, err);
    }
  }
}
