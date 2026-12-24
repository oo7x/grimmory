import {describe, expect, it} from 'vitest';
import {fitWidthZoom, PAGE_GAP, PageLayout} from './page-layout';

/** 96 x 192 CSS pixels at zoom 1. */
const PORTRAIT = {width: 300, height: 600, dpi: 300};
/** 192 x 96 CSS pixels at zoom 1. */
const LANDSCAPE = {width: 200, height: 100, dpi: 100};

describe('PageLayout', () => {
  it('stacks pages by physical size and centres them', () => {
    const layout = new PageLayout([PORTRAIT, LANDSCAPE], 2, 1000);

    expect(layout.boxes).toEqual([
      {top: PAGE_GAP, left: 404, width: 192, height: 384},
      {top: 2 * PAGE_GAP + 384, left: 308, width: 384, height: 192},
    ]);
    expect(layout.width).toBe(1000);
    expect(layout.height).toBe(3 * PAGE_GAP + 384 + 192);
  });

  it('grows beyond the viewport for pages wider than it', () => {
    const layout = new PageLayout([PORTRAIT, LANDSCAPE], 1, 100);

    expect(layout.width).toBe(192 + 2 * PAGE_GAP);
    expect(layout.boxes[1].left).toBe(PAGE_GAP);
  });

  it('finds the page at a position', () => {
    const layout = new PageLayout([PORTRAIT, PORTRAIT, PORTRAIT], 1, 500);
    const second = layout.boxes[1].top;

    expect(layout.pageAt(-50)).toBe(0);
    expect(layout.pageAt(second - 1)).toBe(0);
    expect(layout.pageAt(second)).toBe(1);
    expect(layout.pageAt(99999)).toBe(2);
  });

  it('treats an implausible resolution as 300 dpi', () => {
    const layout = new PageLayout([{width: 300, height: 600, dpi: 1}], 1, 500);

    expect(layout.boxes[0].width).toBe(96);
  });
});

describe('fitWidthZoom', () => {
  it('fits the typical page rather than the widest one', () => {
    const zoom = fitWidthZoom([PORTRAIT, PORTRAIT, LANDSCAPE], 96 * 3 + 2 * PAGE_GAP);

    expect(zoom).toBe(3);
  });
});
