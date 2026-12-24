import init, {wasmSimd128Supported} from 'djvu-rs';
import {DjvuDocument} from './djvu-document';
import {DjvuReply, DjvuRequest, DjvuResult} from './djvu-protocol';

/** Copied from the djvu-rs package by the asset rules in angular.json. */
const ASSETS_URL = '/assets/djvu-rs';

let ready: Promise<void> | undefined;
let djvu: DjvuDocument | undefined;

async function loadDecoder(): Promise<void> {
  const variant = wasmSimd128Supported() ? 'simd128' : 'scalar';
  await init(new URL(`${ASSETS_URL}/${variant}/djvu_rs_bg.wasm`, self.location.origin));
}

function handle(request: DjvuRequest): DjvuResult {
  if (request.type === 'open') {
    djvu = new DjvuDocument(request.data);
    return {type: 'open', pages: djvu.pages()};
  }
  if (!djvu) {
    throw new Error('No document is open');
  }
  return request.type === 'render'
    ? {type: 'render', image: djvu.render(request.page, request.width)}
    : {type: 'text', zones: djvu.text(request.page)};
}

function reply(message: DjvuReply, transfer: Transferable[] = []): void {
  self.postMessage(message, {transfer});
}

async function onRequest(id: number, request: DjvuRequest): Promise<void> {
  try {
    ready ??= loadDecoder();
    await ready;
  } catch (err) {
    reply({id, error: String(err), decoderFailed: true});
    return;
  }
  try {
    const result = handle(request);
    reply({id, result}, result.type === 'render' ? [result.image.pixels.buffer] : []);
  } catch (err) {
    reply({id, error: String(err), decoderFailed: false});
  }
}

self.addEventListener('message', (event: MessageEvent<{id: number; request: DjvuRequest}>) => {
  void onRequest(event.data.id, event.data.request);
});
