import { corePluginCatalog, pluginSettingsPages } from '../../shared/core-plugins/catalog';
import { useHostTranslation } from '../HostTranslation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SettingsIndexModel, SettingsPageOperation } from '../../shared/settings-page';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { AppletIcon } from '../settings-ui/AppletIcon';
import { AppDockMark } from '../ui/AppDockMark';
import { Icon, type IconName } from '../../shared/ui-icons';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';

const pluginIndex = corePluginCatalog.flatMap(({ id, icon }) =>
  Object.entries(pluginSettingsPages)
    .filter(([, owner]) => owner === id)
    .map(([pageId]) => [pageId, icon] as const),
);
const indexIcons: Partial<Record<string, IconName>> = {
  ribbon: 'ribbon-bow',
  titlebar: 'grip-horizontal',
  notifications: 'bell',
  sound: 'volume',
  'command-triggers': 'bolt',
  ...Object.fromEntries(pluginIndex),
};

export function SettingsIndex({
  content,
  act,
  pending = false,
}: {
  content: SettingsIndexModel;
  act(op: SettingsPageOperation): void;
  pending?: boolean;
}) {
  const { t } = useHostTranslation();
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(content.query),
    [resultHighlighted, setResultHighlighted] = useState(false);
  const results = content.results;
  useEffect(() => setQuery(content.query), [content.query]);
  const change = (text: string) => {
    setResultHighlighted(false);
    setQuery(text);
    act({ kind: 'search', text });
  };
  const choose = (id: string) => act({ kind: 'move', itemId: id });
  const searching = !!query.trim();
  const hostPages = content.navigation.filter(
    (p) => !p.owner && !Object.hasOwn(pluginSettingsPages, p.id),
  );
  const pluginPages = pluginIndex.flatMap(([pageId]) =>
    content.navigation.filter((page) => page.id === pageId),
  );
  const appletPages = content.navigation.filter((p) => p.owner);
  const navigation = useItemNavigation({
    items: [...hostPages, ...pluginPages, ...appletPages],
    selectedId: content.page.id,
    enabled: !searching,
    onActivate: (page) => act({ kind: 'select', pageId: page.id }),
    onPointerSelect: (page) => act({ kind: 'select', pageId: page.id }),
  });
  const resultNavigation = useItemNavigation({
    items: results,
    enabled: searching,
    onActivate: (item) => choose(item.id),
    onPointerSelect: (item) => choose(item.id),
  });
  const selected = resultHighlighted
    ? results.findIndex((item) => item.id === resultNavigation.activeId)
    : -1;
  useLayoutEffect(() => {
    // A new query starts at its first result. Live reordering instead retains the stable ID.
    const withinResults = !!resultNavigation.rootProps.ref.current?.contains(
      document.activeElement,
    );
    setResultHighlighted(withinResults);
    if (results[0]) {
      if (withinResults) resultNavigation.focusItem(results[0].id);
      else resultNavigation.setActiveItem(results[0].id);
    }
  }, [content.query]);
  const row = (p: SettingsIndexModel['navigation'][number]) => (
    <button
      key={p.id}
      {...navigation.itemProps(p.id)}
      data-testid={`settings-nav:${p.id}`}
      className={p.id === content.page.id ? 'selected' : undefined}
      aria-current={p.id === content.page.id ? 'page' : undefined}
    >
      <span className="settings-index-icon" aria-hidden="true">
        {p.appletIcon ? (
          <AppletIcon applet={p.appletIcon} size={18} />
        ) : p.id === 'about' ? (
          <AppDockMark />
        ) : (
          indexIcons[p.id] && <Icon name={indexIcons[p.id]!} />
        )}
      </span>
      <span title={p.title}>{p.title}</span>
    </button>
  );
  return (
    <>
      <SettingsInput
        ref={searchInput}
        className="settings-search"
        type="search"
        role="combobox"
        aria-label={t('settings.search')}
        placeholder={t('settings.searchPlaceholder')}
        maxLength={512}
        disabled={pending}
        value={query}
        aria-expanded={searching}
        aria-controls="settings-results"
        aria-autocomplete="list"
        aria-activedescendant={
          searching && selected >= 0 ? `setting-result-${selected}` : undefined
        }
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.nativeEvent.isComposing ||
            e.keyCode === 229 ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey
          )
            return;
          if (e.key === 'Escape') {
            e.preventDefault();
            change('');
          } else if (searching && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            const length = results.length;
            if (length) {
              const next =
                e.key === 'ArrowDown'
                  ? Math.min(selected + 1, length - 1)
                  : Math.max(selected - 1, 0);
              resultNavigation.setActiveItem(results[next].id);
              setResultHighlighted(true);
            }
          } else if (e.key === 'Enter' && searching && selected >= 0 && results[selected]) {
            e.preventDefault();
            if (!e.repeat) choose(results[selected].id);
          }
        }}
      />
      <div {...navigation.rootProps} className="sidebar-extensions">
        {searching ? (
          <>
            <p className="settings-result-count" role="status">
              {t('settings.resultCount', { count: results.length })}
            </p>
            <div
              {...resultNavigation.rootProps}
              id="settings-results"
              role="listbox"
              aria-label={t('settings.searchResults')}
              tabIndex={-1}
              onKeyDown={(event) => {
                resultNavigation.rootProps.onKeyDown(event);
                if (
                  event.defaultPrevented ||
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229 ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey
                )
                  return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  searchInput.current?.focus();
                }
              }}
            >
              {results.map((item, index) => (
                <button
                  id={`setting-result-${index}`}
                  key={item.id}
                  {...resultNavigation.itemProps(item.id)}
                  role="option"
                  aria-selected={selected === index}
                  className={selected === index ? 'selected' : undefined}
                  onFocus={() => setResultHighlighted(true)}
                >
                  <span>{item.title}</span>
                  <small>{item.pageTitle}</small>
                  {item.unavailableReason && <small>{item.unavailableReason}</small>}
                </button>
              ))}
            </div>
            {!results.length && <p className="muted">{t('settings.searchEmpty')}</p>}
          </>
        ) : (
          <>
            <h3 className="settings-applet-heading" data-testid="settings-host-heading">
              {t('settings.index.hostHeading')}
            </h3>
            <div aria-label={t('settings.host')} data-testid="settings-host-pages">
              {hostPages.map(row)}
            </div>
            {pluginPages.length > 0 && (
              <>
                <h3 className="settings-applet-heading">{t('settings.index.pluginHeading')}</h3>
                <div
                  aria-label={t('settings.index.pluginHeading')}
                  data-testid="settings-plugin-pages"
                >
                  {pluginPages.map(row)}
                </div>
              </>
            )}
            <h3 className="settings-applet-heading">Applet</h3>
            <div aria-label={t('settings.applets')} data-testid="settings-applet-pages">
              {appletPages.map(row)}
            </div>
          </>
        )}
      </div>
    </>
  );
}
