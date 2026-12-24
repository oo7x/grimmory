import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import init from 'djvu-rs';
import {beforeAll, describe, expect, it} from 'vitest';
import {DjvuDocument} from './djvu-document';

/**
 * Two bilevel pages whose left half is black: 40x60 at 100 dpi with the words "Hello DjVu", and
 * 60x40 at 200 dpi without text. Made with DjVuLibre's cjb2, djvm and djvused.
 */
const TWO_PAGES = 'QVQmVEZPUk0AAADSREpWTURJUk0AAAAigQACAAAAOgAAAKz//+i/iiKsA9VctyRPoIJVOb2UhZVQ30ZPUk0AAABqREpWVUlORk8AAAAKACgAPBgAZAAWAVNqYnoAAAAMg2u6TCmStRLhnbx/VFhUegAAADj//6qIZEBHIQbECy6xaSp3iD6fROIUusKyE9IvMFdoATb2+S1d2syU/VZeXRHV+nJwz25vj72qAEZPUk0AAAAqREpWVUlORk8AAAAKADwAKBgAyAAWAVNqYnoAAAAMgiwEJUezb7H6ABo/';

function toBuffer(base64: string): ArrayBuffer {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer;
}

describe('DjvuDocument', () => {
  beforeAll(async () => {
    await init(readFileSync(resolve('node_modules/djvu-rs/simd128/djvu_rs_bg.wasm')));
  });

  it('reads the size of every page', () => {
    expect(new DjvuDocument(toBuffer(TWO_PAGES)).pages()).toEqual([
      {width: 40, height: 60, dpi: 100},
      {width: 60, height: 40, dpi: 200},
    ]);
  });

  it('renders a page smoothly at a reduced width', () => {
    const {width, height, pixels} = new DjvuDocument(toBuffer(TWO_PAGES)).render(0, 5);

    expect([width, height]).toEqual([5, 8]);
    // Black, black, half covered, white, white
    expect([0, 1, 2, 3, 4].map(x => pixels[x * 4])).toEqual([0, 0, 128, 255, 255]);
  });

  it('does not render beyond the stored resolution', () => {
    const {width, height, pixels} = new DjvuDocument(toBuffer(TWO_PAGES)).render(1, 5000);

    expect([width, height]).toEqual([60, 40]);
    expect(pixels).toHaveLength(60 * 40 * 4);
  });

  it('extracts positioned text, or nothing without a text layer', () => {
    const djvu = new DjvuDocument(toBuffer(TWO_PAGES));

    expect(djvu.text(0)).toEqual([
      {t: 'Hello', x: 4, y: 10, w: 14, h: 10},
      {t: 'DjVu', x: 22, y: 10, w: 14, h: 10},
    ]);
    expect(djvu.text(1)).toEqual([]);
  });

  it('rejects files that are not DjVu', () => {
    expect(() => new DjvuDocument(new ArrayBuffer(16))).toThrow();
  });
});
