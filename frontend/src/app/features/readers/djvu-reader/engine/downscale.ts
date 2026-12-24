interface Coverage {
  /** First output pixel that a source pixel covers. */
  index: Uint32Array;
  /** Fraction of the source pixel that falls on it; the rest falls on the next one. */
  share: Float32Array;
}

/** Splits each source pixel between the one or two output pixels it covers. */
function coverage(sourceSize: number, targetSize: number): Coverage {
  const index = new Uint32Array(sourceSize);
  const share = new Float32Array(sourceSize);
  const step = targetSize / sourceSize;
  for (let i = 0; i < sourceSize; i++) {
    const start = i * step;
    const first = Math.min(targetSize - 1, Math.floor(start));
    index[i] = first;
    share[i] = first === targetSize - 1 ? 1 : Math.min(1, (first + 1 - start) / step);
  }
  return {index, share};
}

/**
 * Shrinks an opaque RGBA image by averaging the area each output pixel covers.
 *
 * djvu-rs can render at a lower resolution itself, but it does not average the text mask, which
 * makes small text jagged and bold. The target must not be larger than the source.
 */
export function downscale(
  source: Uint8ClampedArray, sourceWidth: number, sourceHeight: number, width: number, height: number
): Uint8ClampedArray<ArrayBuffer> {
  const target = new Uint8ClampedArray(width * height * 4);
  const columns = coverage(sourceWidth, width);
  const rows = coverage(sourceHeight, height);
  const area = (width / sourceWidth) * (height / sourceHeight);

  // One spare pixel, so the last column can write its (empty) share of the next one
  const line = new Float32Array((width + 1) * 3);
  let current = new Float32Array(width * 3);
  let next = new Float32Array(width * 3);
  let targetRow = 0;

  const flush = (): void => {
    let out = targetRow * width * 4;
    for (let i = 0; i < current.length; i += 3) {
      target[out++] = current[i] * area;
      target[out++] = current[i + 1] * area;
      target[out++] = current[i + 2] * area;
      target[out++] = 255;
    }
    current.fill(0);
    [current, next] = [next, current];
    targetRow++;
  };

  let offset = 0;
  for (let y = 0; y < sourceHeight; y++) {
    if (rows.index[y] !== targetRow) {
      flush();
    }
    line.fill(0);
    for (let x = 0; x < sourceWidth; x++, offset += 4) {
      const column = columns.index[x] * 3;
      const share = columns.share[x];
      const rest = 1 - share;
      const r = source[offset];
      const g = source[offset + 1];
      const b = source[offset + 2];
      line[column] += r * share;
      line[column + 1] += g * share;
      line[column + 2] += b * share;
      line[column + 3] += r * rest;
      line[column + 4] += g * rest;
      line[column + 5] += b * rest;
    }
    const share = rows.share[y];
    const rest = 1 - share;
    for (let i = 0; i < current.length; i++) {
      current[i] += line[i] * share;
      next[i] += line[i] * rest;
    }
  }
  flush();
  return target;
}
