/** Messages between the DjVu engine and its worker. Page indexes are 0-based. */

export interface DjvuPageInfo {
  /** Size in pixels at the resolution the page is stored in. */
  width: number;
  height: number;
  /** Stored pixels per inch. */
  dpi: number;
}

export interface DjvuPageImage {
  width: number;
  height: number;
  /** RGBA. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

/** A word or line of the text layer, positioned in stored page pixels. */
export interface DjvuTextZone {
  t: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DjvuRequest =
  | {type: 'open'; data: ArrayBuffer}
  | {type: 'render'; page: number; width: number}
  | {type: 'text'; page: number};

export type DjvuResult =
  | {type: 'open'; pages: DjvuPageInfo[]}
  | {type: 'render'; image: DjvuPageImage}
  | {type: 'text'; zones: DjvuTextZone[]};

export type DjvuReply =
  | {id: number; result: DjvuResult}
  | {id: number; error: string; decoderFailed: boolean};
