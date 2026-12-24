import {WasmDocument, WasmPage, WasmPixmap, WasmRenderRequest} from 'djvu-rs';
import {DjvuPageImage, DjvuPageInfo, DjvuTextZone} from './djvu-protocol';
import {downscale} from './downscale';

/** Largest intermediate render, about 256 MB of RGBA. Only poster-sized scans are above it. */
const MAX_SOURCE_PIXELS = 64_000_000;

/** An open document. Requires djvu-rs to be initialised. */
export class DjvuDocument {
  private readonly document: WasmDocument;
  private readonly pixmap = new WasmPixmap();

  constructor(data: ArrayBuffer) {
    this.document = WasmDocument.from_bytes(new Uint8Array(data));
  }

  pages(): DjvuPageInfo[] {
    return Array.from({length: this.document.page_count()}, (_, index) => this.withPage(index, page => {
      const dpi = page.dpi();
      return {width: page.width_at(dpi), height: page.height_at(dpi), dpi};
    }));
  }

  /** Renders a page to the given width, or at its stored resolution if that is smaller. */
  render(index: number, targetWidth: number): DjvuPageImage {
    return this.withPage(index, page => {
      const request = new WasmRenderRequest(sourceDpi(page));
      try {
        page.render_request(request, this.pixmap);
      } finally {
        request.free();
      }
      const sourceWidth = this.pixmap.width();
      const sourceHeight = this.pixmap.height();
      if (targetWidth >= sourceWidth) {
        return {width: sourceWidth, height: sourceHeight, pixels: new Uint8ClampedArray(this.pixmap.view())};
      }
      const width = Math.max(1, Math.round(targetWidth));
      const height = Math.min(sourceHeight, Math.max(1, Math.round(sourceHeight * width / sourceWidth)));
      return {width, height, pixels: downscale(this.pixmap.view(), sourceWidth, sourceHeight, width, height)};
    });
  }

  text(index: number): DjvuTextZone[] {
    const json = this.withPage(index, page => page.text_zones_json(page.dpi()));
    if (!json) {
      return [];
    }
    // SAFETY: djvu-rs documents this shape for text_zones_json
    return JSON.parse(json) as DjvuTextZone[];
  }

  private withPage<T>(index: number, use: (page: WasmPage) => T): T {
    const page = this.document.page(index);
    try {
      return use(page);
    } finally {
      page.free();
    }
  }
}

function sourceDpi(page: WasmPage): number {
  const dpi = page.dpi();
  const pixels = page.width_at(dpi) * page.height_at(dpi);
  return pixels <= MAX_SOURCE_PIXELS ? dpi : Math.max(1, Math.floor(dpi * Math.sqrt(MAX_SOURCE_PIXELS / pixels)));
}
