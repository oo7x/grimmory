import {describe, expect, it} from 'vitest';
import {downscale} from './downscale';

function grey(...values: number[]): Uint8ClampedArray {
  return new Uint8ClampedArray(values.flatMap(value => [value, value, value, 255]));
}

function red(pixels: Uint8ClampedArray): number[] {
  return Array.from(pixels).filter((_, index) => index % 4 === 0);
}

describe('downscale', () => {
  it('averages whole blocks of pixels', () => {
    const result = downscale(grey(0, 100, 200, 200, 100, 200, 0, 0), 4, 2, 2, 1);

    expect(red(result)).toEqual([100, 100]);
  });

  it('splits pixels that straddle two output pixels', () => {
    // Each output pixel covers one and a half source pixels
    expect(red(downscale(grey(0, 150, 255), 3, 1, 2, 1))).toEqual([50, 220]);
    expect(red(downscale(grey(0, 150, 255), 1, 3, 1, 2))).toEqual([50, 220]);
  });

  it('keeps a flat, opaque image flat and opaque at any ratio', () => {
    const source = new Uint8ClampedArray(37 * 23 * 4).fill(255);
    for (const [width, height] of [[36, 22], [20, 13], [7, 5], [1, 1], [37, 23]]) {
      const result = downscale(source, 37, 23, width, height);

      expect(result).toHaveLength(width * height * 4);
      expect(result.every(value => value === 255)).toBe(true);
    }
  });
});
