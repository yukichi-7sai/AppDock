import { useId } from 'react';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { Icon } from '../Icon';
import { useHostTranslation } from '../HostTranslation';
import {
  ListIcon,
  SettingsListLayout,
  SettingsTableControls,
  SettingsListToolbarActions,
} from '../settings-ui/SettingsListTable';
import { SettingsTableEmptyRow } from '../settings-ui/SettingsTable';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';

const listLabels = {
  ai: {
    add: 'settings.aiConnectionDialog.add',
    count: 'settings.aiSettings.serverCount',
  },
  tts: {
    add: 'settings.ttsServers.add',
    count: 'settings.ttsServers.serverCount',
  },
  imageAi: {
    add: 'imageAi.add',
    count: 'imageAi.serverCount',
  },
} as const;

type ServerEntry = {
  id: string;
  name: string;
  baseUrl: string;
  authentication?: 'none' | 'bearer';
};
type ServerStatuses = NonNullable<SettingsPageAuxiliary['ai']>['connections'];
const keyLabels = {
  saved: 'settings.generation.keySaved',
  missing: 'settings.generation.keyMissing',
  unavailable: 'settings.generation.keyUnavailable',
} as const;

function serverKeyState(
  authentication: ServerEntry['authentication'],
  status?: ServerStatuses[number],
) {
  if (!status || authentication === 'none') return;
  if (status.error) return 'unavailable';
  if (status.apiKeyConfigured) return 'saved';
  // Older speech connections infer authentication from the stored key.
  if (authentication === 'bearer') return 'missing';
}

export function GenerationServerList<Server extends ServerEntry>({
  kind,
  servers,
  defaultId,
  statuses,
  busy,
  presetName,
  model,
  voice,
  onEdit,
  onCopy,
  onDelete,
  onOrder,
}: {
  kind: keyof typeof listLabels;
  servers: Server[];
  defaultId?: string;
  statuses?: ServerStatuses;
  busy: boolean;
  presetName(server: Server): string;
  model(server: Server): string | undefined;
  voice?(server: Server): string;
  onEdit(server: Server | null): void;
  onCopy(server: Server): void;
  onDelete(server: Server): void;
  onOrder(ordered: string[], original: string[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const labels = listLabels[kind];
  const speech = kind === 'tts';
  const listId = useId();
  const statusById = new Map(statuses?.map((status) => [status.id, status]));
  const serverCells = (server: Server, index: number, ordering: boolean) => {
    const defaultVoice = voice?.(server);
    const status = statusById.get(server.id);
    const keyState = serverKeyState(server.authentication, status);
    const keyLabel = keyState && t(keyLabels[keyState]);
    const keyId = keyState ? `${listId}-key-${index}` : undefined;
    return (
      <>
        {' '}
        <td className="settings-list-wrap">
          <div className="ai-server-heading">
            <span className="ai-server-identity">
              {ordering ? (
                <strong>{server.name || server.id}</strong>
              ) : (
                <button
                  type="button"
                  className="settings-name-link"
                  disabled={busy}
                  aria-haspopup="dialog"
                  aria-describedby={keyId}
                  onClick={() => onEdit(server)}
                >
                  {server.name || server.id}
                </button>
              )}
              {keyState && (
                <span
                  className="ai-server-key"
                  id={keyId}
                  data-key-state={keyState}
                  role="img"
                  aria-label={keyLabel}
                  title={keyLabel}
                >
                  <Icon name="key" size={15} />
                </span>
              )}
            </span>
            <small>{presetName(server)}</small>
            {server.id === defaultId && (
              <span className="ai-default-badge">{t('settings.aiSettings.default')}</span>
            )}
          </div>
          <small>{server.baseUrl || t('settings.aiSettings.unsetUrl')}</small>
        </td>
        <td className="settings-list-wrap">
          {model(server) || (speech ? null : t('settings.aiSettings.perCall'))}
          {defaultVoice && <small>{defaultVoice}</small>}
          {status?.error && (
            <small className="error-text">{t('settings.aiSettings.checkKey')}</small>
          )}
        </td>
      </>
    );
  };
  return (
    <SettingsListLayout
      orderBusy={busy}
      startOrder={() => ({
        ids: servers.map((s) => s.id),
        headings: [
          t('settings.aiSettings.server'),
          t(speech ? 'settings.ttsSettings.modelsAndVoices' : 'settings.aiSettings.model'),
        ],
        label: (i) => servers[i].name || servers[i].id,
        cells: (i) => serverCells(servers[i], i, true),
        apply: onOrder,
      })}
      title={t('settings.generation.registeredServers')}
      actionsAlign="start"
      tableClassName="generation-server-table"
      frame={{ count: <span role="status">{t(labels.count, { count: servers.length })}</span> }}
      toolbar={
        <SettingsTableControls
          title={t('settings.generation.registeredServers')}
          actions={
            <SettingsListToolbarActions
              adaptive
              addLabel={t(labels.add)}
              addDisabled={busy}
              onAdd={() => onEdit(null)}
              orderLabel={t(speech ? 'settings.ttsServers.order' : 'settings.aiSettings.order')}
              orderDisabled={busy || servers.length < 2}
            />
          }
        />
      }
    >
      <colgroup>
        <col span={2} />
        <col className="generation-server-actions-column" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t('settings.aiSettings.server')}</th>
          <th scope="col">
            {t(speech ? 'settings.ttsSettings.modelsAndVoices' : 'settings.aiSettings.model')}
          </th>
          <th scope="col" className="settings-list-actions-heading">
            {t('settings.aiSettings.actions')}
          </th>
        </tr>
      </thead>
      <tbody>
        {servers.map((server, index) => {
          return (
            <tr key={server.id} data-ai-connection={server.id}>
              {serverCells(server, index, false)}
              <td className="settings-list-actions-cell">
                <div className="settings-list-actions ai-row-actions" {...buttonGroupProps()}>
                  <button
                    type="button"
                    className="settings-list-icon"
                    disabled={busy}
                    aria-label={t('settings.aiSettings.serverSettings', { name: server.name })}
                    aria-haspopup="dialog"
                    title={t('settings.aiSettings.settings')}
                    onClick={() => onEdit(server)}
                  >
                    <ListIcon kind="pencil" />
                  </button>
                  <button
                    type="button"
                    className="settings-list-icon"
                    disabled={busy}
                    aria-label={t('settings.generation.copyServer', { name: server.name })}
                    title={t('settings.generation.copy')}
                    onClick={() => onCopy(server)}
                  >
                    <ListIcon kind="copy" />
                  </button>
                  <button
                    type="button"
                    className="settings-list-icon settings-list-delete"
                    disabled={busy}
                    aria-label={t('settings.aiSettings.deleteServerLabel', { name: server.name })}
                    title={t('settings.aiSettings.delete')}
                    onClick={() => onDelete(server)}
                  >
                    <ListIcon kind="delete" />
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
        {!servers.length && (
          <SettingsTableEmptyRow
            colSpan={3}
            title={t(speech ? 'settings.ttsServers.empty' : 'settings.aiSettings.empty')}
            description={speech ? undefined : t('settings.aiSettings.emptyHint')}
          />
        )}
      </tbody>
    </SettingsListLayout>
  );
}
