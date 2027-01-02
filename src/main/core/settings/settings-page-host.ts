import { hostText } from '../../../shared/i18n';
import { randomUUID } from 'node:crypto';
import type {
  SettingsPageAction,
  SettingsPageConnection,
  SettingsPageRequest,
  SettingsInputModeRequest,
  SettingsPaletteRequest,
  SettingsImagePreviewRequest,
  SettingsPageLinkRequest,
} from '../../../shared/settings-page';
import type { SettingsPageSession } from './settings-page';

/** One host-owned settings surface, independent of UI providers and native views. */
export class SettingsPageHost {
  private current?: {
    id: string;
    request: SettingsPageRequest;
    page: SettingsPageSession;
    sentRevision?: number;
    offeredRevision?: number;
  };
  private opening = 0;
  constructor(
    private options: {
      allowed(request: SettingsPageRequest): boolean;
      create(request: SettingsPageRequest): SettingsPageSession | Promise<SettingsPageSession>;
      flush(): Promise<void>;
      changed(connection: SettingsPageConnection): void;
      activeChanged?(): void;
    },
  ) {}
  async open(request: SettingsPageRequest): Promise<SettingsPageConnection> {
    const sequence = ++this.opening;
    if (!request || !this.options.allowed(request))
      throw Error(hostText('services.settingsPageHost.targetChanged'));
    // The first mount has no UI to acknowledge a flush yet.
    if (this.current) await this.options.flush();
    if (sequence !== this.opening || !this.options.allowed(request))
      throw Error(hostText('services.settingsPageHost.targetChanged'));
    this.close();
    const id = randomUUID();
    const bound = { ...request, id };
    const page = await this.options.create(bound);
    if (sequence !== this.opening || !this.options.allowed(request)) {
      page.dispose();
      throw Error(hostText('services.settingsPageHost.targetChanged'));
    }
    this.current = { id, request: bound, page };
    this.options.activeChanged?.();
    const snapshot = this.current.page.snapshot();
    this.current.sentRevision = snapshot.revision;
    return { connectionId: id, snapshot };
  }
  isOpen() {
    const current = this.current;
    return !!current && this.options.allowed(current.request) && current.page.isCurrent();
  }
  private bound(id: string) {
    const current = this.current;
    if (
      !current ||
      current.id !== id ||
      !this.options.allowed(current.request) ||
      !current.page.isCurrent()
    )
      throw Error(hostText('services.settingsPageHost.staleConnection'));
    return current;
  }
  get(id: string) {
    return this.bound(id).page.snapshot();
  }
  async act(id: string, action: SettingsPageAction) {
    const current = this.bound(id);
    const response = await current.page.act(action);
    this.bound(id);
    current.offeredRevision = Math.max(current.offeredRevision ?? -1, response.model.revision);
    return response;
  }
  /** An act reply may be lost. Suppress the next push only after renderer acceptance. */
  acknowledge(id: string, revision: number) {
    const current = this.current;
    if (!current || current.id !== id || !Number.isSafeInteger(revision)) return;
    if (revision === current.offeredRevision && revision > (current.sentRevision ?? -1))
      current.sentRevision = revision;
  }
  async navigate(id: string, request: SettingsPageLinkRequest) {
    // Successful navigation may dispose the source page. Never return its stale model.
    await this.bound(id).page.navigate(request);
  }
  async input(id: string, request: SettingsInputModeRequest) {
    await this.bound(id).page.input(request);
    this.bound(id);
  }
  async palette(id: string, request: SettingsPaletteRequest) {
    const result = await this.bound(id).page.palette(request);
    this.bound(id);
    return result;
  }
  async previewImage(id: string, request: SettingsImagePreviewRequest) {
    const result = await this.bound(id).page.previewImage(request);
    this.bound(id);
    return result;
  }
  close(id?: string) {
    if (id && this.current?.id !== id) return;
    const current = this.current;
    this.current = undefined;
    current?.page.dispose();
    if (current) this.options.activeChanged?.();
  }
  refresh() {
    const current = this.current;
    if (current && this.options.allowed(current.request) && current.page.isCurrent()) {
      const snapshot = current.page.snapshot();
      if (snapshot.revision === current.sentRevision) return;
      current.sentRevision = snapshot.revision;
      this.options.changed({ connectionId: current.id, snapshot });
    }
  }
  dispose() {
    this.opening++;
    this.close();
  }
}
