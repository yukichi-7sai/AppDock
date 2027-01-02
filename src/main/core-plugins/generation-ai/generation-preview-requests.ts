import { auditSecrets, redactAudit } from '../../core/logging/audit-redaction';

type PreviewPage = 'ai' | 'tts' | 'image-ai';
export type GenerationRequestObserver = (init: RequestInit | undefined) => void;

/** Only a settings preview supplies an observer. The adapter sends the original request. */
export function observeGenerationFetch(
  fetcher: typeof fetch,
  observer?: GenerationRequestObserver,
): typeof fetch {
  if (!observer) return fetcher;
  return (input, init) => {
    observer(init);
    return fetcher(input, init);
  };
}

export class GenerationPreviewRequests {
  private requests = new Map<string, string[]>();

  constructor(private changed: () => void) {}

  begin(page: PreviewPage): GenerationRequestObserver {
    const previous = this.requests.get(page);
    const bodies: string[] = [];
    this.requests.set(page, bodies);
    if (previous?.length) this.changed();
    return (init) => {
      if (
        this.requests.get(page) !== bodies ||
        typeof init?.body !== 'string' ||
        init.signal?.aborted
      )
        return;
      try {
        const body: unknown = JSON.parse(init.body, function (key, value) {
          // audio.cpp also accepts inline WAV bytes without a data URL prefix.
          return key === 'data' && this.type === 'base64' ? '[BINARY]' : value;
        });
        const safe = redactAudit(body, auditSecrets(new Headers(init.headers)));
        bodies.push(JSON.stringify(safe.value, null, 2));
        this.changed();
      } catch {
        // A display-only observer must not affect generation.
      }
    };
  }

  json(page: string): readonly string[] | undefined {
    const bodies = this.requests.get(page);
    return bodies?.length ? [...bodies] : undefined;
  }

  clear() {
    this.requests.clear();
  }
}
