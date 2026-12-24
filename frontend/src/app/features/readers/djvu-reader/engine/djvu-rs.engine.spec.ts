import {TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {DjvuEngineLoadError} from './djvu-engine';
import {DjvuPageInfo, DjvuReply, DjvuRequest, DjvuResult} from './djvu-protocol';
import {DjvuRsEngine} from './djvu-rs.engine';
import {PAGE_GAP} from './page-layout';

const VIEWPORT = {width: 624, height: 500};
/** 600 x 900 CSS pixels at zoom 1, which is also the fitted zoom for the viewport above. */
const PAGE: DjvuPageInfo = {width: 1875, height: 2812.5, dpi: 300};
const PAGE_STEP = 900 + PAGE_GAP;

type Reply = {result: DjvuResult} | {error: string; decoderFailed: boolean};

/** Answers like the real worker, asynchronously, with blank pages. */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static pages: DjvuPageInfo[] = [];
  static answer: (request: DjvuRequest) => Reply;

  readonly requests: DjvuRequest[] = [];
  readonly terminate = vi.fn();

  constructor() {
    super();
    FakeWorker.instances.push(this);
  }

  postMessage({id, request}: {id: number; request: DjvuRequest}): void {
    this.requests.push(request);
    const reply = {id, ...FakeWorker.answer(request)} as DjvuReply;
    queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {data: reply})));
  }

  rendered(): number[] {
    return this.requests.flatMap(request => request.type === 'render' ? [request.page + 1] : []);
  }
}

function answer(request: DjvuRequest): Reply {
  switch (request.type) {
    case 'open':
      return {result: {type: 'open', pages: FakeWorker.pages}};
    case 'render':
      return {result: {type: 'render', image: {width: 1, height: 1, pixels: new Uint8ClampedArray(4)}}};
    case 'text':
      return {result: {type: 'text', zones: [{t: `page${request.page + 1}`, x: 10, y: 20, w: 90, h: 30}]}};
  }
}

describe('DjvuRsEngine', () => {
  let host: HTMLElement;
  let engine: DjvuRsEngine;
  let width: number;
  let resize: () => void;

  beforeEach(() => {
    FakeWorker.instances = [];
    FakeWorker.pages = Array.from({length: 20}, () => PAGE);
    FakeWorker.answer = answer;
    width = VIEWPORT.width;
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('ImageData', class {});
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('ResizeObserver', class {
      readonly observe = vi.fn();
      readonly disconnect = vi.fn();

      constructor(callback: () => void) {
        resize = callback;
      }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT.height);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => 20 * PAGE_STEP + PAGE_GAP);
    TestBed.configureTestingModule({providers: [DjvuRsEngine]});
    engine = TestBed.inject(DjvuRsEngine);
    host = document.createElement('div');
  });

  afterEach(() => {
    engine.destroy();
    vi.restoreAllMocks();
  });

  function viewport(): HTMLElement {
    return host.querySelector<HTMLElement>('.djvu-viewport')!;
  }

  function shownPages(): number[] {
    return [...host.querySelectorAll<HTMLElement>('.djvu-page')].map(page => Number(page.dataset['page']));
  }

  function scroll(top: number): void {
    viewport().scrollTop = top;
    viewport().dispatchEvent(new Event('scroll'));
  }

  async function open(page?: number): Promise<FakeWorker> {
    await engine.open(host, new ArrayBuffer(4), {page, theme: 'dark'});
    return FakeWorker.instances[0];
  }

  it('opens on the start page and decodes only the pages around it, nearest first', async () => {
    const worker = await open(7);

    expect(engine.page()).toBe(7);
    expect(engine.pageCount()).toBe(20);
    expect(engine.zoom()).toBe(1);
    expect(viewport().scrollTop).toBe(6 * PAGE_STEP);
    expect(shownPages()).toEqual([6, 7, 8]);
    await vi.waitFor(() => expect(host.querySelectorAll('.djvu-text')).toHaveLength(3));
    expect(worker.rendered()).toEqual([7, 6, 8]);
    expect(worker.requests).toContainEqual({type: 'render', page: 6, width: 600});
  });

  it('tracks the current page while scrolling and drops pages far away', async () => {
    await open();

    scroll(4 * PAGE_STEP);
    expect(engine.page()).toBe(5);
    expect(shownPages()).toEqual([4, 5, 6]);

    scroll(20 * PAGE_STEP + PAGE_GAP - VIEWPORT.height);
    expect(engine.page()).toBe(20);
  });

  it('skips pages that were scrolled past before they were decoded', async () => {
    const worker = await open();
    scroll(9 * PAGE_STEP);
    scroll(15 * PAGE_STEP);

    await vi.waitFor(() => expect(worker.rendered()).toContain(17));
    expect(worker.rendered()).not.toContain(10);
  });

  it('keeps the requested page current even if the scroll position cannot tell it apart', async () => {
    // Ten pages fit on the screen at once
    FakeWorker.pages = Array.from({length: 20}, () => ({width: 1875, height: 100, dpi: 300}));
    await open(3);
    viewport().dispatchEvent(new Event('scroll'));

    expect(engine.page()).toBe(3);
  });

  it('clamps page jumps to the document', async () => {
    await open();

    engine.goToPage(500);
    expect(engine.page()).toBe(20);
    engine.goToPage(-3);
    expect(engine.page()).toBe(1);
  });

  it('zooms around the centre of the screen and renders again at the new size', async () => {
    const worker = await open(5);
    await vi.waitFor(() => expect(worker.rendered()).toHaveLength(3));
    const centre = (viewport().scrollTop + 250 - PAGE_GAP - 4 * PAGE_STEP) / 900;

    engine.zoomIn();

    expect(engine.zoom()).toBeCloseTo(1.2);
    expect(engine.page()).toBe(5);
    expect((viewport().scrollTop + 250 - PAGE_GAP - 4 * (1080 + PAGE_GAP)) / 1080).toBeCloseTo(centre);
    await vi.waitFor(() => expect(worker.requests).toContainEqual({type: 'render', page: 4, width: 720}));
  });

  it('refits pages on resize until the zoom is changed by hand', async () => {
    await open();

    width = 324;
    resize();
    expect(engine.zoom()).toBe(0.5);

    engine.zoomIn();
    width = 624;
    resize();
    expect(engine.zoom()).toBeCloseTo(0.6);

    engine.fitWidth();
    expect(engine.zoom()).toBe(1);
  });

  it('limits the zoom a document opens with, but not an explicit fit to width', async () => {
    width = 1824;
    await open();
    expect(engine.zoom()).toBe(1.25);

    engine.fitWidth();
    expect(engine.zoom()).toBe(3);
  });

  it('never renders above the resolution of the scan', async () => {
    const worker = await open();
    for (let i = 0; i < 20; i++) {
      engine.zoomIn();
    }

    expect(engine.zoom()).toBe(8);
    await vi.waitFor(() => expect(worker.requests).toContainEqual({type: 'render', page: 0, width: 1875}));
  });

  it('zooms with ctrl+wheel only', async () => {
    await open();

    const plain = new WheelEvent('wheel', {deltaY: -20, cancelable: true});
    viewport().dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(engine.zoom()).toBe(1);

    // jsdom ignores ctrlKey in WheelEventInit on some versions
    const pinch = Object.defineProperty(new WheelEvent('wheel', {deltaY: -20, cancelable: true}), 'ctrlKey', {value: true});
    viewport().dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
    expect(engine.zoom()).toBeCloseTo(Math.exp(0.1));
  });

  it('turns pages and zooms from the keyboard, leaving browser shortcuts alone', async () => {
    await open(2);
    const press = (init: KeyboardEventInit): boolean =>
      viewport().dispatchEvent(new KeyboardEvent('keydown', {...init, cancelable: true}));

    press({key: 'ArrowRight'});
    expect(engine.page()).toBe(3);
    press({key: 'ArrowLeft'});
    expect(engine.page()).toBe(2);
    press({key: '+'});
    expect(engine.zoom()).toBeCloseTo(1.2);
    press({key: '-'});
    expect(engine.zoom()).toBeCloseTo(1);
    expect(press({key: '+', ctrlKey: true})).toBe(true);
    expect(engine.zoom()).toBeCloseTo(1);
  });

  it('leaves the arrow keys to sideways scrolling only while the current page is too wide', async () => {
    FakeWorker.pages = [PAGE, {...PAGE, width: 3 * PAGE.width}, PAGE];
    await open(1);
    const pressRight = (): boolean =>
      viewport().dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', cancelable: true}));

    pressRight();
    expect(engine.page()).toBe(2);
    expect(pressRight()).toBe(true);
    expect(engine.page()).toBe(2);
  });

  it('takes the focus, so the keyboard works right away', async () => {
    document.body.append(host);
    await open();

    expect(document.activeElement).toBe(viewport());
    host.remove();
  });

  it('adds selectable text over the page', async () => {
    await open();

    await vi.waitFor(() => expect(host.querySelector('.djvu-text')).not.toBeNull());
    const layer = host.querySelector<HTMLElement>('.djvu-text')!;
    expect(layer.textContent).toBe('page1 ');
    expect(layer.style.transform).toBe(`scale(${600 / 1875})`);
  });

  it('reports a broken page once and still shows the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    FakeWorker.answer = request => request.type === 'render' && request.page === 0
      ? {error: 'corrupt', decoderFailed: false}
      : answer(request);
    const worker = await open();

    await vi.waitFor(() => expect(host.querySelectorAll('.djvu-text')).toHaveLength(2));
    expect(worker.rendered()).toEqual([1, 2]);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('tells a decoder that cannot be loaded apart from a broken document', async () => {
    FakeWorker.answer = () => ({error: 'offline', decoderFailed: true});
    await expect(open()).rejects.toBeInstanceOf(DjvuEngineLoadError);

    FakeWorker.answer = () => ({error: 'not a DjVu file', decoderFailed: false});
    await expect(open()).rejects.not.toBeInstanceOf(DjvuEngineLoadError);

    FakeWorker.pages = [];
    FakeWorker.answer = answer;
    await expect(open()).rejects.toThrow('no pages');
  });

  it('fails to open when the worker script cannot be loaded', async () => {
    const opening = open();
    FakeWorker.instances[0].dispatchEvent(new Event('error'));

    await expect(opening).rejects.toBeInstanceOf(DjvuEngineLoadError);
  });

  it('follows the theme and cleans up once destroyed', async () => {
    const worker = await open();
    engine.setTheme('light');
    expect(viewport().dataset['theme']).toBe('light');

    engine.destroy();
    engine.destroy();

    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(host.childElementCount).toBe(0);
  });

  it('shows nothing when destroyed while opening', async () => {
    const opening = open();
    engine.destroy();
    await opening;

    expect(host.childElementCount).toBe(0);
    expect(engine.pageCount()).toBeNull();
  });
});
