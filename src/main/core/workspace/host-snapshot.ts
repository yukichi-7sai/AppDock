import type { HostSnapshot, SettingsSnapshot } from '../../../shared/contracts';
import { hostStartupTiming } from '../logging/host-startup-timing';

/** Private renderer transport. Reads stay live; only unchanged projection/delivery is reused. */
export class HostSnapshotCache {
  private current?: { source: SettingsSnapshot['value']; signature: string; model: HostSnapshot };
  private revision = 0;
  constructor(
    private options: {
      read(): Omit<HostSnapshot, 'revision'>;
      settings(): SettingsSnapshot;
    },
  ) {}
  get(): HostSnapshot;
  get(afterRevision: number | undefined): HostSnapshot | undefined;
  get(afterRevision?: number): HostSnapshot | undefined {
    const { source, signature } = hostStartupTiming.measure('hostSnapshotCheck', () => {
      const source = this.options.read();
      // Settled settings are replaced on save. Their identity covers the large value;
      // current health/revision metadata and all live presentation state remain in the key.
      return {
        source,
        signature: JSON.stringify({
          ...source,
          settings: { ...source.settings, value: undefined },
        }),
      };
    });
    if (this.current?.source !== source.settings.value || this.current.signature !== signature) {
      const model = hostStartupTiming.measure('hostSnapshot', () => ({
        ...source,
        settings: this.options.settings(),
        revision: ++this.revision,
      }));
      this.current = { source: source.settings.value, signature, model };
    }
    return this.current.model.revision === afterRevision ? undefined : this.current.model;
  }
}
