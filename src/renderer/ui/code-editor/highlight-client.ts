import workerUrl from './highlight.worker?worker&url';
import type { SpaceCodeHighlight } from '../../../shared/space-code-highlight';
import type { SpaceCodeLanguage } from '../../../shared/space-text-formats';

// Vite fingerprints the worker together with its imported engine, grammars and themes.
export const highlightBuild = new URL(workerUrl, import.meta.url).pathname.split('/').at(-1)!;
export class CodeHighlightWorker {
  private worker?: Worker;
  private sequence = 0;
  private pending = new Map<number, (value?: SpaceCodeHighlight) => void>();

  async run(
    source: string,
    language: SpaceCodeLanguage,
    signal?: AbortSignal,
  ): Promise<SpaceCodeHighlight | undefined> {
    if (signal?.aborted) return undefined;
    if (!this.worker) {
      const worker = new Worker(workerUrl, { type: 'module', name: 'code-highlight' });
      worker.onmessage = ({ data }) => this.pending.get(data.id)?.(data.value);
      worker.onerror = worker.onmessageerror = () => this.dispose();
      this.worker = worker;
    }
    const worker = this.worker;
    const id = ++this.sequence;
    return new Promise((resolve) => {
      const finish = (value?: SpaceCodeHighlight) => {
        this.pending.delete(id);
        signal?.removeEventListener('abort', abort);
        resolve(value);
      };
      const abort = () => {
        finish();
        // A synchronous Shiki call cannot observe cancellation inside the worker.
        if (!this.pending.size) this.dispose();
      };
      this.pending.set(id, finish);
      signal?.addEventListener('abort', abort, { once: true });
      try {
        worker.postMessage({ id, source, language });
      } catch {
        this.dispose();
      }
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const finish of this.pending.values()) finish();
  }
}
