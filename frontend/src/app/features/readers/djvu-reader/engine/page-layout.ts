import {DjvuPageInfo} from './djvu-protocol';

/** Space around and between pages, in CSS pixels. */
export const PAGE_GAP = 12;

const CSS_PIXELS_PER_INCH = 96;

export interface PageBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Page width in CSS pixels at its physical size. Implausible resolutions count as 300 dpi, as in DjVuLibre. */
function physicalWidth(page: DjvuPageInfo): number {
  const dpi = page.dpi >= 25 && page.dpi <= 6000 ? page.dpi : 300;
  return page.width * CSS_PIXELS_PER_INCH / dpi;
}

/** Zoom at which a typical page fills the width. The median keeps one fold-out from shrinking every page. */
export function fitWidthZoom(pages: readonly DjvuPageInfo[], viewportWidth: number): number {
  const widths = pages.map(physicalWidth).sort((a, b) => a - b);
  return (viewportWidth - 2 * PAGE_GAP) / widths[widths.length >> 1];
}

/** Positions of all pages in one continuous, horizontally centred column. */
export class PageLayout {
  readonly boxes: readonly PageBox[];
  readonly width: number;
  readonly height: number;

  constructor(pages: readonly DjvuPageInfo[], zoom: number, viewportWidth: number) {
    const widths = pages.map(page => physicalWidth(page) * zoom);
    const contentWidth = widths.reduce((max, width) => Math.max(max, width + 2 * PAGE_GAP), viewportWidth);
    let top = PAGE_GAP;
    this.boxes = pages.map((page, index) => {
      const width = widths[index];
      const box = {top, left: (contentWidth - width) / 2, width, height: page.height * width / page.width};
      top += box.height + PAGE_GAP;
      return box;
    });
    this.width = contentWidth;
    this.height = top;
  }

  /** Index of the page at a vertical position; a gap belongs to the page above it. */
  pageAt(y: number): number {
    let low = 0;
    let high = this.boxes.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.boxes[middle].top <= y) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }
}
