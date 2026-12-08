import { getHostTranslator } from '../../shared/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  SettingsIndexModel,
  SettingsPageModel,
  SettingsPageOperation,
} from '../../shared/settings-page';
import { materialize } from './runtime';
import { SettingsDefaultsContext } from './settings-defaults-context';
import type { SettingsResetScope } from '../../shared/settings-catalog';
import { SettingsTabs } from '../settings-ui/SettingsTabs';
import { settingsItemId } from '../../shared/settings-catalog';
import { aiToolClients, aiToolForItem, aiToolNames } from '../../shared/settings-navigation';
import { McpToolModuleFields } from '../settings-ui/McpToolModuleFields';
import { PageNavigationLink } from '../settings-ui/PageNavigationLink';
import { SettingsForm } from './SettingsForm';
import { SettingsPageFrame } from './SettingsPageFrame';
import { useSettingsConnection, SettingsConnectionProviders } from './SettingsConnection';
import { SettingsPageLayout } from './SettingsPageLayout';
import { SettingsJsonTransferActions } from './SettingsJsonTransferActions';
import { settingsJsonTransferActions } from '../../shared/settings-json-transfer';
import { useConfirmedText } from '../settings-ui/SettingsInput';
import { CodeEditor } from '../ui/code-editor/CodeEditor';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField } from '../settings-ui/SettingsSections';
import { AppletInformationPanel } from '../settings-ui/AppletInformationPanel';
import { AboutInformationPanel } from './AboutSettings';
import { appletSettingsTabs } from '../../shared/setting-tabs';
import { SettingsStatusProvider, SettingsStatusArea } from '../settings-ui/SettingsStatus';
import {
  CommandSettingsNavigation,
  type CommandSettingsTarget,
} from '../settings-ui/CommandSettingsNavigation';
import '../settings-ui/controls.css';
import './settings.css';

function SettingsJsonInput({
  value,
  label,
  onCommit,
}: {
  value: string;
  label: string;
  onCommit(value: string): void;
}) {
  const text = useConfirmedText<HTMLTextAreaElement>(
    { value, onChange: (event) => onCommit(event.currentTarget.value) },
    'newline',
  );
  return (
    <CodeEditor {...text.props} value={text.currentValue} language="json" aria-label={label} />
  );
}

export function SettingsPage({
  ready,
  index,
  context = 'full',
  pageId,
  sidebarWidth = 280,
  onReady,
}: {
  ready: boolean;
  index?: SettingsIndexModel;
  context?: 'full' | 'applet';
  pageId?: string;
  sidebarWidth?: number;
  onReady?(): void;
}) {
  const {
    client,
    model,
    setModel,
    error,
    setError,
    controls,
    loaded,
    showLoading,
    pendingNavigation,
    pendingPage,
    setPendingPage,
  } = useSettingsConnection(ready, context, pageId, sidebarWidth, onReady);
  const t = getHostTranslator(model?.content.language ?? index?.language);
  const [commandTarget, setCommandTarget] = useState<CommandSettingsTarget>();
  const [providerTab, setProviderTab] = useState('');
  const [providerReset, setProviderReset] = useState(0);
  const [providerToolbar, setProviderToolbar] = useState<HTMLSpanElement | null>(null);
  const tabApplet = model?.content.auxiliary.applets?.find(
    (a) => a.id === model.content.page.owner,
  );
  const providerTabs = tabApplet && !model?.content.page.informationOnly
    ? appletSettingsTabs(tabApplet).map((tab) => ({
        key: tab.id,
        icon: ('icon' in tab && tab.icon) || (!tab.provider ? ('settings' as const) : undefined),
        title: tab.title,
        provider: tab.provider?.split('/')[0],
        id: tab.provider?.split('/')[1],
        providerTab: tab.provider,
      }))
    : [];
  const selectedProviderTab =
    providerTabs.find((tab) => tab.key === providerTab) ?? providerTabs[0];
  useEffect(() => {
    setProviderTab('');
    setProviderReset(0);
  }, [model?.content.page.id]);
  useEffect(() => {
    const item = model?.content.move?.itemId;
    const itemKey = item?.slice(item.lastIndexOf('/') + 1);
    const matches = (key: string) => itemKey === encodeURIComponent(key);
    const section = tabApplet?.settingSections?.find(
      (s) =>
        s.settings?.some(
          (key) =>
            matches('setting:' + key) ||
            tabApplet.settingActions?.some(
              (action) => action.settingKey === key && matches('action:' + action.command),
            ),
        ) ||
        s.actions?.some((key) => matches('action:' + key)) ||
        s.pages?.some((key) => matches('page:' + key)) ||
        s.mcpModules?.some((key) => matches('mcp-module:' + key)),
    );
    const declaredTab = tabApplet?.settingsTabs?.find((t) =>
      t.sections.includes(section?.id ?? ''),
    );
    const tab = providerTabs.find(
      (tab) => tab.key === declaredTab?.id || matches('provider:' + tab.provider + ':' + tab.id),
    );
    if (tab) setProviderTab(tab.key);
    else if (item && tabApplet?.settingsTabs?.length) setProviderTab(providerTabs[0].key);
  }, [model?.content.move?.id]);
  const commandNavigationRequest = useRef(0);
  const savedAiTool = model?.content.page.id === 'ai-tools' ? aiToolForItem(model.content.move?.itemId) : undefined;
  useEffect(() => {
    if (savedAiTool) {
      try { localStorage.setItem('appdock.restart-view.aiTool', savedAiTool); } catch {}
    }
  }, [savedAiTool]);
  const [movement, setMovement] = useState({ id: '', text: '' });
  const [confirmation, setConfirmation] = useState<{
    kind: 'reset' | 'storage';
    model: SettingsPageModel;
    scope: SettingsResetScope;
    provider?: { id: string; tab: string; revision: string };
    target: string;
  }>();
  const [disposition, setDisposition] = useState<'keep' | 'share' | 'clear'>('keep');
  const surface = useRef<HTMLDivElement>(null);
  const c = client.current;
  useEffect(() => {
    const move = model?.content.move;
    if (!ready || !c || !move || move.completed || model.content.editing.mode !== 'form') return;
    let done = false,
      highlight: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | null = null;
    const reveal = () => {
      if (done || c.model?.content.move?.id !== move.id) return;
      target =
        surface.current?.querySelector<HTMLElement>(
          `[data-setting-item="${CSS.escape(move.itemId)}"]`,
        ) ?? null;
      if (!target) return;
      done = true;
      observer.disconnect();
      for (let parent: HTMLElement | null = target; parent; parent = parent.parentElement)
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
      target.focus({ preventScroll: true });
      target.classList.add('setting-highlight');
      highlight = setTimeout(() => target?.classList.remove('setting-highlight'), 2000);
      setMovement({
        id: move.id,
        text: t('settings.moved', {
          name:
            model.content.page.items.find((i) => i.id === move.itemId)?.title ?? t('settings.item'),
        }),
      });
      void c.act({ kind: 'moved', requestId: move.id, pageId: move.pageId }).catch(() => {});
    };
    const observer = new MutationObserver(reveal);
    observer.observe(surface.current!, { childList: true, subtree: true });
    const frame = requestAnimationFrame(reveal);
    const timeout = setTimeout(() => {
      observer.disconnect();
      if (!done) setError(t('settings.moveFailed'));
    }, 5000);
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      clearTimeout(highlight);
      observer.disconnect();
      target?.classList.remove('setting-highlight');
    };
  }, [ready, model?.content.move?.id, model?.content.page.id, model?.content.editing.mode]);
  const act = (operation: SettingsPageOperation) => {
    if (operation.kind === 'select' || operation.kind === 'move') {
      commandNavigationRequest.current++;
      setCommandTarget(undefined);
    }
    if (!loaded) {
      if (operation.kind === 'select' || operation.kind === 'move') {
        pendingNavigation.current.push(operation);
        if (operation.kind === 'select') setPendingPage(operation.pageId);
      }
      return;
    }
    return c?.act(operation).catch(() => {});
  };
  const confirm = async (kind: 'reset' | 'storage') => {
    try {
      const current = await c?.preparePageChange();
      if (current) {
        const { page, editing } = current.content;
        const scope: SettingsResetScope =
          tabApplet?.settingsTabs?.length && selectedProviderTab && editing.mode === 'form'
            ? `applet-tab:${selectedProviderTab.key}`
            : 'page';
        const tabTitle =
          selectedProviderTab && editing.mode === 'form' ? selectedProviderTab.title : undefined;
        const provider =
          selectedProviderTab?.provider &&
          selectedProviderTab.id &&
          !tabApplet?.settingsTabs &&
          editing.mode === 'form' &&
          kind === 'reset'
            ? {
                id: selectedProviderTab.provider,
                tab: selectedProviderTab.id,
                revision: String(
                  (
                    (await c!.invoke('providerAction', [
                      selectedProviderTab.provider,
                      'snapshot',
                      {},
                    ])) as { revision?: unknown }
                  ).revision,
                ),
              }
            : undefined;
        if (client.current !== c || c?.model?.content.page.id !== page.id) return;
        setDisposition('keep');
        setConfirmation({
          kind,
          model: current,
          scope,
          provider,
          target: tabTitle
            ? t('settings.resetTarget', { page: page.title, tab: tabTitle })
            : page.title,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const resetFiles = confirmation?.model.content.auxiliary.storage?.files ?? [];
  const resize = (width: number) => {
    if (!model || !loaded) return;
    const value = Math.round(Math.max(220, Math.min(480, width)));
    setModel({ ...model, content: { ...model.content, sidebarWidth: value } });
    act({ kind: 'sidebar-width', width: value });
  };
  const indexContent = loaded ? model!.content : index;
  const frame = (body: ReactNode) => (
    <SettingsConnectionProviders model={model} controls={controls} language={index?.language}>
      <SettingsPageFrame
        surface={surface}
        context={context}
        connectionId={loaded ? model?.id : undefined}
        index={
          indexContent && pendingPage
            ? { ...indexContent, page: { id: pendingPage } }
            : indexContent
        }
        sidebarWidth={loaded ? model!.content.sidebarWidth : sidebarWidth}
        hostWidth={loaded ? model!.content.hostWidth : window.innerWidth}
        pending={!loaded}
        act={act}
        resize={resize}
      >
        {body}
      </SettingsPageFrame>
    </SettingsConnectionProviders>
  );
  if (!ready || !model || !c || !controls)
    return frame(
      <div className="settings-page-layout settings-page-loading" aria-busy={!error}>
        <SettingsStatusProvider
          error={ready ? error : undefined}
          target={t('settings.loadingTarget')}
        >
          <div className="settings-loading-body">
            {error ? (
              <p>{t('settings.loadFailed')}</p>
            ) : (
              showLoading && <p role="status">{t('settings.loading')}</p>
            )}
          </div>
          <SettingsStatusArea />
        </SettingsStatusProvider>
      </div>,
    );
  const { page, navigation, editing } = model.content;
  const openGenerationAi = () => c.openGenerationAi();
  const editor = c.editor(model);
  const headingApplet =
    page.kind === 'applet' && !page.collection && !page.unavailableReason
      ? model.content.auxiliary.applets?.find((applet) => applet.id === page.owner)
      : undefined;
  return frame(
    <>
      <SettingsPageLayout
        page={page}
        mode={editing.mode}
        pending={editing.pending}
        error={error || editing.error || ''}
        heading={
          page.id === 'about' && !page.unavailableReason ? (
            <AboutInformationPanel
              settings={editor.value}
              extensions={model.content.auxiliary.applets ?? []}
              runtime={model.content.auxiliary.runtime!}
              graphics={model.content.auxiliary.graphics}
              stats={model.content.auxiliary.aboutStats}
              version={model.content.auxiliary.version ?? ''}
              busy={editing.pending}
              openApplets={() => act({ kind: 'select', pageId: 'applets' })}
              openCommands={() =>
                c.invoke('openCommandCenter').catch((reason) => setError(String(reason)))
              }
            />
          ) : headingApplet ? (
            <AppletInformationPanel
              key={headingApplet.id}
              applet={headingApplet}
              management={model.content.auxiliary.appletManagement}
              stats={model.content.auxiliary.appletStats}
              invoke={c.invoke}
              updateSource={editor.value.extensions[headingApplet.id]?.updateSource}
              busy={editing.pending}
              headingLevel={1}
            />
          ) : undefined
        }
        onMode={(mode) => {
          act({ kind: 'edit', action: { type: 'mode', value: mode } });
        }}
        onFormToolbar={setProviderToolbar}
        viewTabs={savedAiTool && (
          <SettingsTabs
            id="ai-tools" className="tabs" ariaLabel={t('settings.aiTools.title')}
            tabs={aiToolClients} value={savedAiTool} label={(tab) => aiToolNames[tab]}
            itemId={(tab) => settingsItemId(page.id, tab)}
            change={(tab) => {
              if (tab !== savedAiTool) act({ kind: 'move', itemId: settingsItemId(page.id, tab) });
            }}
          />
        )}
        formTabs={
          providerTabs.length
            ? providerTabs.map((tab) => ({
                id: tab.key,
                icon: tab.icon,
                title: tab.title,
                selected: selectedProviderTab?.key === tab.key,
                select: () => {
                  if (editing.mode === 'form') setProviderTab(tab.key);
                  else
                    void c
                      .act({ kind: 'edit', action: { type: 'mode', value: 'form' } })
                      .then(() => setProviderTab(tab.key))
                      .catch(() => {});
                },
              }))
            : undefined
        }
        storage={model.content.auxiliary.storage}
        onLocalSettings={(enabled) => {
          if (!enabled) void confirm('storage');
          else
            void c.invoke('set-local-settings', [true]).catch((error) => setError(String(error)));
        }}
        onReset={() => void confirm('reset')}
        jsonDescription={providerTabs.length ? t('services.providers.jsonHint') : undefined}
        resetLabel={
          editing.mode === 'form' && providerTabs.length > 0 ? t('settings.resetTab') : undefined
        }
        onOpenFile={(scope) =>
          void c.invoke('open-settings', [scope]).catch((error) => setError(String(error)))
        }
        jsonFileActions={
          model.content.actions[settingsJsonTransferActions.preview] && (
            <SettingsJsonTransferActions
              key={page.id}
              client={c}
              title={page.title}
              pending={editing.pending}
              onError={setError}
            />
          )
        }
        onReload={() => act({ kind: 'edit', action: { type: 'reload' } })}
        announcement={
          <span key={movement.id} className="settings-live" role="status" aria-live="polite">
            {movement.text}
          </span>
        }
      >
        {page.informationOnly ? (
          <>
            <p role="status">{t('settings.appletInformation.dependenciesBlocked')}</p>
            <McpToolModuleFields
              modules={model.content.auxiliary.appletMcpModules?.modules ?? []}
              pageId={page.id}
              notice="settings.mcpToolModules.dependenciesRequired"
              error={model.content.auxiliary.appletMcpModules?.error}
            />
          </>
        ) : page.unavailableReason ? (
          <SettingsField title={t('settings.availability')} description={page.unavailableReason} />
        ) : editing.mode === 'json' ? (
          <SettingsJsonInput
            label={t('settings.jsonInput')}
            value={c.text(model)}
            onCommit={(value) => c.setText(value)}
          />
        ) : (
          <CommandSettingsNavigation.Provider
            value={
              context === 'full'
                ? {
                    page: page.id,
                    assignments: {
                      'touchpad-gestures': new Set(
                        model.content.auxiliary.commandAssignments?.['touchpad-gestures'] ?? [],
                      ),
                      shortcuts: new Set(
                        model.content.auxiliary.commandAssignments?.shortcuts ?? [],
                      ),
                      gestures: new Set(model.content.auxiliary.commandAssignments?.gestures ?? []),
                    },
                    target: commandTarget?.page === page.id ? commandTarget : undefined,
                    clear: () => setCommandTarget(undefined),
                    open: (pageId, command) => {
                      if (pageId === 'command-triggers')
                        return c
                          .preparePageChange()
                          .then(() => c.invoke('openCommandAssignments', [command.id]));
                      const request = ++commandNavigationRequest.current;
                      void c
                        .act({ kind: 'select', pageId })
                        .then(() => {
                          if (
                            request !== commandNavigationRequest.current ||
                            c.model?.content.page.id !== pageId
                          )
                            return;
                          setCommandTarget({
                            page: pageId,
                            id: command.id,
                            title: command.title,
                            providerSettings: command.providerSettings,
                            request,
                          });
                          if (command.providerSettings)
                            setProviderTab(
                              command.providerSettings.providerId +
                                '/' +
                                command.providerSettings.tab,
                            );
                        })
                        .catch(() => {});
                    },
                  }
                : null
            }
          >
            <SettingsDefaultsContext.Provider
              value={materialize(model, model.content.defaults ?? {})}
            >
              {page.id !== 'notifications' && model.content.auxiliary.generationAiNotice && (
                <p role="status">
                  {t(page.kind === 'applet' && model.content.auxiliary.generationAiNotice === 'settings.generationAi.disabled'
                    ? 'settings.generationAi.auditionOff' : model.content.auxiliary.generationAiNotice)}
                  {page.kind === 'applet' && (
                    <> <PageNavigationLink kind="page" label={t('settings.generationAi.manage')}
                      onOpen={openGenerationAi} /></>
                  )}
                </p>
              )}
              <SettingsForm
                providerTab={selectedProviderTab?.providerTab ?? ''}
                providerReset={providerReset}
                appletTab={selectedProviderTab?.key}
                providerToolbar={providerToolbar}
                model={model}
                editor={editor}
                select={(pageId) => act({ kind: 'select', pageId })}
                invoke={c.invoke}
                onOpenGenerationAi={openGenerationAi}
                onOpenNotificationCenter={async () => {
                  await c.preparePageChange();
                  await window.dock.executeCommand('appdock.notifications.open');
                }}
              />
            </SettingsDefaultsContext.Provider>
          </CommandSettingsNavigation.Provider>
        )}
      </SettingsPageLayout>
      {confirmation && (
        <SettingsDialog
          className="settings-reset-dialog"
          applyAppearance={confirmation.kind === 'reset' || disposition !== 'keep' ? 'destructive' : 'primary'}
          focusCancel
          title={
            confirmation.kind === 'reset'
              ? t(confirmation.scope !== 'page' ? 'settings.resetTab' : 'settings.reset')
              : t('settings.switchShared')
          }
          onClose={() => setConfirmation(undefined)}
          applyLabel={
            confirmation.kind === 'reset' ? t('settings.resetApply') : t('settings.switchApply')
          }
          onApply={async () => {
            const expected = confirmation.model;
            if (confirmation.kind === 'storage')
              await c.invoke('set-local-settings', [
                false,
                expected.content.auxiliary.storage?.revision,
                disposition,
                expected.content.auxiliary.storage?.signature,
              ]);
            else if (confirmation.provider) {
              if (c.model?.content.page.id !== expected.content.page.id)
                throw Error(t('settings.inputError.confirmationChanged'));
              await c.invoke('providerAction', [
                confirmation.provider.id,
                'reset',
                {
                  tab: confirmation.provider.tab,
                  expectedRevision: confirmation.provider.revision,
                },
              ]);
              setProviderReset((value) => value + 1);
            } else
              await c.act({
                kind: 'edit',
                action: {
                  type: 'reset-page',
                  pageId: expected.content.page.id,
                  scope: confirmation.scope,
                  revision: expected.content.auxiliary.storage?.revision ?? -1,
                  storageScope: expected.content.auxiliary.storage?.signature,
                  before: expected.content.jsonValues ?? expected.content.values,
                },
              });
          }}
        >
          <SettingsField
            title={t('settings.target')}
            description={
              confirmation.kind === 'reset'
                ? confirmation.target
                : confirmation.model.content.page.title
            }
          />
          {confirmation.kind === 'reset' ? (
            <>
              <SettingsField
                title={t('settings.resetContents')}
                description={t(
                  confirmation.provider
                    ? 'services.providers.resetHint'
                    : confirmation.model.content.page.id === 'command-triggers'
                      ? 'settings.commandTriggerOptions.reset'
                      : ['shortcuts', 'gestures', 'touchpad-gestures'].includes(
                            confirmation.model.content.page.id,
                          )
                        ? 'settings.resetFormDescription'
                        : 'settings.resetDescription',
                )}
              />
              {resetFiles.length > 0 && (
                <SettingsField
                  title={t('settings.storage.title')}
                  description={resetFiles
                    .map(
                      (file) =>
                        `${file.scope === 'local' ? t('settings.storage.local') : file.scope === 'device' ? t('settings.storage.device') : t('settings.storage.shared')} (${file.name})`,
                    )
                    .join('、')}
                />
              )}
              {resetFiles.some((file) => file.scope === 'shared') && (
                <SettingsField
                  title={t('settings.shared.effect')}
                  description={t('settings.shared.effectDescription')}
                />
              )}
            </>
          ) : (
            <SettingsField
              title={t('general.files.device')}
              className="settings-field-wide"
              description={
                disposition === 'share' ? t('settings.shared.replaceDescription') : undefined
              }
            >
              <label>
                <input
                  type="radio"
                  name="settings-disposition"
                  checked={disposition === 'share'}
                  onChange={() => setDisposition('share')}
                />
                {t('settings.shared.copy')}
              </label>
              <label>
                <input
                  type="radio"
                  name="settings-disposition"
                  checked={disposition === 'clear'}
                  onChange={() => setDisposition('clear')}
                />
                {t('settings.shared.clear')}
              </label>
              <label>
                <input
                  type="radio"
                  name="settings-disposition"
                  checked={disposition === 'keep'}
                  onChange={() => setDisposition('keep')}
                />
                {t('settings.shared.keep')}
              </label>
            </SettingsField>
          )}
        </SettingsDialog>
      )}
    </>,
  );
}
