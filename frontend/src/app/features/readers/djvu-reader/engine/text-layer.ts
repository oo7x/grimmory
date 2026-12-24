import {DjvuPageInfo, DjvuTextZone} from './djvu-protocol';

const FONT_FAMILY = 'sans-serif';
const MEASURE_FONT_SIZE = 100;

let measureContext: CanvasRenderingContext2D | null = null;

function measure(text: string): number {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) {
    return 0;
  }
  measureContext.font = `${MEASURE_FONT_SIZE}px ${FONT_FAMILY}`;
  return measureContext.measureText(text).width / MEASURE_FONT_SIZE;
}

/**
 * Builds an invisible copy of the page's text over the scan, so it can be selected and copied.
 * It is laid out in stored page pixels; {@link scaleTextLayer} fits it to the shown page.
 */
export function createTextLayer(page: DjvuPageInfo, zones: readonly DjvuTextZone[]): HTMLElement {
  const layer = document.createElement('div');
  layer.className = 'djvu-text';
  layer.style.width = `${page.width}px`;
  layer.style.height = `${page.height}px`;

  let previous: DjvuTextZone | undefined;
  for (const zone of zones) {
    if (previous && Math.abs(zone.y + zone.h / 2 - previous.y - previous.h / 2) > Math.max(zone.h, previous.h) / 2) {
      layer.append(document.createElement('br'));
    }
    previous = zone;

    const span = document.createElement('span');
    span.textContent = `${zone.t.trim()} `;
    span.style.left = `${zone.x}px`;
    span.style.top = `${zone.y}px`;
    span.style.font = `${Math.max(1, zone.h)}px/1 ${FONT_FAMILY}`;
    const naturalWidth = measure(zone.t.trim()) * zone.h;
    if (naturalWidth > 0) {
      span.style.transform = `scaleX(${zone.w / naturalWidth})`;
    }
    layer.append(span);
  }
  return layer;
}

export function scaleTextLayer(layer: HTMLElement, page: DjvuPageInfo, shownWidth: number): void {
  layer.style.transform = `scale(${shownWidth / page.width})`;
}
