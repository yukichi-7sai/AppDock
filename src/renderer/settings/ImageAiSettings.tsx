import { generationSettingSupported } from '../../shared/generation-adapter-settings';
import { HostMessage, useHostTranslation } from '../HostTranslation';
import { useEffect, useRef, useState } from 'react';
import type { SettingsControlEditor } from '../settings-ui/api';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import {
  defaultImageAiSettings,
  imageAiPresetLabel,
  type ImageAiConnection,
} from '../../shared/image-ai';
import { SettingsSection, SettingsField, SettingsContent } from '../settings-ui/SettingsSections';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { settingsItemId } from '../../shared/settings-catalog';
import { GenerationServerList } from './GenerationServerList';
import { ImageAiConnectionDialog } from './ImageAiConnectionDialog';
import type { AiInvoke } from './AiConnectionDialog';
import { GenerationPreviewActions } from './GenerationPreviewActions';
import { SettingsTextarea } from '../settings-ui/SettingsInput';

export function ImageAiSettingsForm({
  editor,
  auxiliary,
  generationUnavailable,
  requestJson,
  invoke,
  busy,
}: {
  editor: SettingsControlEditor;
  generationUnavailable: boolean;
  auxiliary?: SettingsPageAuxiliary['imageAi'];
  requestJson?: readonly string[];
  invoke: AiInvoke;
  busy: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const value = editor.value.imageAi ?? defaultImageAiSettings();
  const [selection, setSelection] = useState('');
  const server =
    value.connections.find((v) => v.id === selection) ??
    value.connections.find((v) => v.id === value.defaultConnectionId) ??
    value.connections[0];
  const [dialog, setDialog] = useState<{
    kind: 'edit' | 'copy' | 'delete';
    original: ImageAiConnection | null;
    status?: NonNullable<SettingsPageAuxiliary['imageAi']>['connections'][number];
  } | null>(null);
  const change = (next: typeof value) => editor.edit({ ...editor.value, imageAi: next });
  const open = (kind: 'edit' | 'copy' | 'delete', original: ImageAiConnection | null) =>
    setDialog({
      kind,
      original: original ? structuredClone(original) : null,
      status: auxiliary?.connections.find((v) => v.id === original?.id),
    });
  return (
    <div className="settings-sections ai-settings">
      <SettingsSection title={translate('settings.sections.behavior')}>
        <SettingsField
          title={translate('settings.aiSettings.defaultConnection')}
          {...settingAnchor('image-ai', 'defaultConnectionId')}
        >
          <select
            aria-label={translate('settings.aiSettings.defaultConnection')}
            value={value.defaultConnectionId ?? ''}
            onChange={(e) => change({ ...value, defaultConnectionId: e.target.value || undefined })}
          >
            <option value="">{translate('settings.aiSettings.perCall')}</option>
            {value.defaultConnectionId &&
              !value.connections.some((v) => v.id === value.defaultConnectionId) && (
                <option value={value.defaultConnectionId}>
                  {translate('settings.aiSettings.missingConnection')}
                  {value.defaultConnectionId}
                </option>
              )}
            {value.connections.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </SettingsField>
      </SettingsSection>
      <SettingsContent
        className="ai-connection-table"
        data-testid="ai-connections"
        {...settingAnchor('image-ai', 'connections')}
      >
        <GenerationServerList
          kind="imageAi"
          servers={value.connections}
          defaultId={value.defaultConnectionId}
          statuses={auxiliary?.connections}
          busy={busy}
          presetName={(server) => imageAiPresetLabel(server.preset ?? 'openai')}
          model={(server) =>
            generationSettingSupported('image', server, 'defaultModel') ? server.defaultModel : ''
          }
          onEdit={(server) => open('edit', server)}
          onCopy={(server) => open('copy', server)}
          onDelete={(server) => open('delete', server)}
          onOrder={(ordered, original) => invoke('imageAiOrderConnections', [original, ordered])}
        />
      </SettingsContent>
      {(dialog?.kind === 'edit' || dialog?.kind === 'copy') && (
        <SettingsMcpScope itemId={settingsItemId('image-ai', 'connections')}>
          <ImageAiConnectionDialog
            connections={value.connections}
            original={dialog.kind === 'copy' ? null : dialog.original}
            copyFrom={dialog.kind === 'copy' ? (dialog.original ?? undefined) : undefined}
            status={dialog.status}
            invoke={invoke}
            onClose={() => setDialog(null)}
          />
        </SettingsMcpScope>
      )}
      {dialog?.kind === 'delete' && dialog.original && (
        <SettingsDialog
          title={translate('settings.aiSettings.deleteServer')}
          applyLabel={translate('settings.aiSettings.delete')}
          applyAppearance="destructive"
          onClose={() => setDialog(null)}
          onApply={() =>
            invoke('imageAiDeleteConnection', [dialog.original, dialog.status?.keyRevision])
          }
        >
          <p>
            <HostMessage
              message="settings.aiSettings.deleteConfirmation"
              values={{ name: <strong>{dialog.original.name}</strong> }}
            />
          </p>
          <p className="muted">{translate('imageAi.deleteHint')}</p>
        </SettingsDialog>
      )}
      <SettingsSection
        title={translate('imageAi.test')}
        description={translate('imageAi.testHint')}
        {...settingAnchor('image-ai', 'preview')}
      >
        <SettingsField title={translate('settings.generation.server')}>
          <select
            aria-label={translate('settings.aiSettings.testServer')}
            value={server?.id ?? ''}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="" disabled>
              {translate('settings.aiSettings.selectServer')}
            </option>
            {value.connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.name}
              </option>
            ))}
          </select>
        </SettingsField>
        <ImagePreviewInput server={server} busy={busy || generationUnavailable} invoke={invoke} requestJson={requestJson} />
      </SettingsSection>
    </div>
  );
}

function ImagePreviewInput({
  server,
  busy,
  invoke,
  requestJson,
}: {
  server?: ImageAiConnection;
  busy: boolean;
  invoke: AiInvoke;
  requestJson?: readonly string[];
}) {
  const { t } = useHostTranslation();
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState('');
  const request = useRef<{ cancel(): Promise<unknown> } | null>(null);
  useEffect(() => {
    setImages([]);
    setError('');
    setPending(false);
    return () => {
      const active = request.current;
      request.current = null;
      void active?.cancel().catch(() => {});
    };
  }, [server?.id]);
  async function generate() {
    if (request.current || !server || !prompt.trim()) return;
    const id = crypto.randomUUID();
    const active = { cancel: () => invoke('imageAiCancelPreview', [id]) };
    request.current = active;
    setImages([]);
    setError('');
    setPending(true);
    try {
      const result = (await invoke('imageAiPreview', [id, server.id, prompt])) as string[];
      if (request.current === active) setImages(result);
    } catch (reason) {
      if (request.current === active)
        setError(
          reason instanceof Error ? reason.message : t('settings.aiSettings.operationFailed'),
        );
    } finally {
      if (request.current === active) {
        request.current = null;
        setPending(false);
      }
    }
  }
  return (
    <>
      <SettingsField title={t('imageAi.prompt')} error={error}>
        <SettingsTextarea
          aria-label={t('imageAi.prompt')}
          commitOn="input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <GenerationPreviewActions
          requestJson={requestJson}
          startLabel={t('imageAi.generate')}
          stopLabel={t('settings.aiSettings.cancel')}
          startDisabled={busy || pending || !server || !prompt.trim()}
          stopDisabled={!pending}
          onStart={() => void generate()}
          onStop={() => void request.current?.cancel().catch((reason) => setError(String(reason)))}
        />
      </SettingsField>
      {pending && (
        <SettingsContent role="status">{t('settings.aiSettings.generating')}</SettingsContent>
      )}
      {!!images.length && (
        <SettingsField title={t('imageAi.result')} className="settings-field-wide">
          <div className="image-settings-preview">
            {images.map((src, index) => (
              <img key={index} src={src} alt={t('imageAi.resultAlt', { index: index + 1 })} />
            ))}
          </div>
        </SettingsField>
      )}
    </>
  );
}
