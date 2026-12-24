import {DjvuEngineLoadError} from './djvu-engine';
import {DjvuPageImage, DjvuPageInfo, DjvuReply, DjvuRequest, DjvuResult, DjvuTextZone} from './djvu-protocol';

interface PendingCall {
  resolve: (result: DjvuResult) => void;
  reject: (error: Error) => void;
}

/** Decodes a DjVu document in a worker, so that large scans do not block the page. */
export class DjvuWorkerClient {
  private readonly worker = new Worker(new URL('./djvu.worker', import.meta.url), {type: 'module'});
  private readonly pending = new Map<number, PendingCall>();
  private nextId = 0;

  constructor() {
    this.worker.addEventListener('message', (event: MessageEvent<DjvuReply>) => this.settle(event.data));
    this.worker.addEventListener('error', event => {
      this.rejectAll(new DjvuEngineLoadError(event.message || 'The DjVu worker failed'));
    });
  }

  /** Takes ownership of {@code data}. */
  async open(data: ArrayBuffer): Promise<DjvuPageInfo[]> {
    const result = await this.call({type: 'open', data}, [data]);
    return result.type === 'open' ? result.pages : [];
  }

  async render(page: number, width: number): Promise<DjvuPageImage | null> {
    const result = await this.call({type: 'render', page, width});
    return result.type === 'render' ? result.image : null;
  }

  async text(page: number): Promise<DjvuTextZone[]> {
    const result = await this.call({type: 'text', page});
    return result.type === 'text' ? result.zones : [];
  }

  destroy(): void {
    this.worker.terminate();
    this.rejectAll(new Error('The DjVu document was closed'));
  }

  private call(request: DjvuRequest, transfer: Transferable[] = []): Promise<DjvuResult> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, {resolve, reject});
      this.worker.postMessage({id, request}, transfer);
    });
  }

  private settle(reply: DjvuReply): void {
    const call = this.pending.get(reply.id);
    this.pending.delete(reply.id);
    if ('result' in reply) {
      call?.resolve(reply.result);
    } else {
      call?.reject(reply.decoderFailed ? new DjvuEngineLoadError(reply.error) : new Error(reply.error));
    }
  }

  private rejectAll(error: Error): void {
    this.pending.forEach(call => call.reject(error));
    this.pending.clear();
  }
}
