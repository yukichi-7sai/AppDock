import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import type { RibbonView, RibbonApi } from '../../shared/workspace-ui';
import type { RibbonPlacement } from '../../shared/ribbon';
import './style.css';
import './ribbon-items.css';
import './ribbon-badges.css';
import { RibbonIcon, ribbonLabel } from './RibbonButton';
import {
  buttonGroupProps,
  onButtonGroupKeyDown,
} from '../ui/item-navigation/ButtonGroupNavigation';
import './ribbon-group.css';
declare global {
  interface Window {
    appdockRibbon: RibbonApi;
  }
}
const api = window.appdockRibbon;
const invalidateAnchor = () => {
  void api.invalidateAnchor().catch(() => {});
};

export function Ribbon({ embedded = false }: { embedded?: boolean }) {
  const root = useRef<HTMLElement>(null);
  const topList = useRef<HTMLDivElement>(null);
  const bottomList = useRef<HTMLDivElement>(null);
  const { t } = useHostTranslation();
  const [model, setModel] = useState<RibbonView>();
  const [error, setError] = useState('');
  const [session, setSession] = useState('');
  const [priorityPlacement, setPriorityPlacement] = useState<RibbonPlacement>('top');
  useLayoutEffect(() => {
    const top = topList.current;
    const bottom = bottomList.current;
    if (!top || !bottom) return;
    const measure = () => {
      // Measure the lists inside their viewports so clipped rows still count.
      setPriorityPlacement(
        top.getBoundingClientRect().height <= bottom.getBoundingClientRect().height
          ? 'top'
          : 'bottom',
      );
    };
    measure();
    window.addEventListener('resize', invalidateAnchor);
    const observer = new ResizeObserver(() => {
      measure();
      invalidateAnchor();
    });
    observer.observe(document.documentElement);
    observer.observe(top);
    observer.observe(bottom);
    return () => {
      window.removeEventListener('resize', invalidateAnchor);
      observer.disconnect();
    };
  }, []);
  useEffect(
    () =>
      api.onFocus((edge) => {
        const buttons = [
          ...(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
        ];
        (edge === 'first' ? buttons[0] : buttons.at(-1))?.focus();
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    const accept = (next: RibbonView) => {
      if (live)
        setModel((current) =>
          current && current.epoch === next.epoch && current.revision > next.revision
            ? current
            : next,
        );
    };
    const unsubscribe = api.onChanged(accept);
    void api
      .connect()
      .then((connection) => {
        if (!live) return;
        accept(connection.snapshot);
        setSession(connection.sessionId);
      })
      .catch((e) => setError(String(e)));
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (session && model) void api.ready(session).catch((e) => setError(String(e)));
  }, [session, !!model]);
  useEffect(() => {
    if (!embedded) document.documentElement.dataset.theme = model?.dark ? 'dark' : 'light';
  }, [embedded, model?.dark]);
  const invoke = (actionId: string, button?: HTMLButtonElement) => {
    if (!model) return;
    setError('');
    void api
      .invoke({
        epoch: model.epoch,
        requestId: crypto.randomUUID(),
        actionId,
        ...(button
          ? {
              anchor: (() => {
                const r = button.getBoundingClientRect();
                const x = Math.max(0, r.x),
                  y = Math.max(0, r.y);
                return {
                  x,
                  y,
                  width: Math.min(innerWidth, r.right) - x,
                  height: Math.min(innerHeight, r.bottom) - y,
                };
              })(),
            }
          : {}),
      })
      .catch((e) => setError(String(e)));
  };
  const item = (item: RibbonView['items'][number]): React.ReactNode => {
    if (item.kind === 'group')
      return (
        <div
          className="ribbon-group"
          key={item.id}
          data-expanded={item.expanded}
          data-colored={!!item.color}
          data-expansion={item.expansion}
          style={{ '--ribbon-group-color': item.color || 'transparent' } as React.CSSProperties}
        >
          <button
            data-ribbon-id={item.id}
            className={item.selected ? 'active' : ''}
            title={item.disabledReason || ribbonLabel(item)}
            aria-label={ribbonLabel(item)}
            aria-expanded={item.expanded}
            aria-controls={item.expansion === 'persistent' ? `children-${item.id}` : undefined}
            aria-haspopup={item.expansion === 'temporary' ? 'dialog' : undefined}
            disabled={!item.enabled}
            onClick={(e) => invoke(item.actionId!, e.currentTarget)}
            onKeyDown={(e) => {
              if (
                (e.key === 'ArrowRight' && !item.expanded) ||
                (e.key === 'ArrowLeft' && item.expanded)
              ) {
                e.preventDefault();
                invoke(item.actionId!, e.currentTarget);
              }
            }}
          >
            <RibbonIcon item={item} asset={api.asset} />
            <span className="ribbon-disclosure" aria-hidden="true">
              {item.expanded ? '−' : '+'}
            </span>
          </button>
          {item.expansion === 'persistent' && item.expanded && (
            <div
              id={`children-${item.id}`}
              role="group"
              aria-label={item.title}
              className="ribbon-children"
            >
              {item.children?.map(renderItem)}
            </div>
          )}
        </div>
      );
    return item.kind === 'separator' ? (
      <div
        key={item.id}
        className="ribbon-separator"
        role="separator"
        data-ribbon-id={item.id}
        aria-label={item.title}
      />
    ) : (
      <button
        key={item.id}
        data-ribbon-id={item.id}
        title={item.disabledReason || (item.badge ? ribbonLabel(item) : item.tooltip)}
        aria-label={ribbonLabel(item)}
        aria-current={item.selected ? 'page' : undefined}
        aria-expanded={
          item.id === 'ribbon-display-mode' ? model?.displayMode === 'expanded' : undefined
        }
        disabled={!item.enabled}
        className={`${item.selected ? 'active' : ''}${item.id === 'ribbon-display-mode' ? ' ribbon-mode-toggle' : ''}`}
        onClick={() => invoke(item.actionId!)}
      >
        <RibbonIcon item={item} asset={api.asset} />
      </button>
    );
  };
  const renderItem = item;
  const top = model?.items.filter((item) => item.placement === 'top') ?? [];
  const bottom = model?.items.filter((item) => item.placement === 'bottom') ?? [];
  return (
    <aside
      {...buttonGroupProps('vertical')}
      ref={root}
      className="activity-rail ribbon-surface"
      data-workspace-theme="ribbon"
      onPointerEnter={() => {
        void api.pointer(true);
      }}
      onPointerLeave={() => {
        void api.pointer(false);
      }}
      data-display-mode={model?.displayMode ?? 'compact'}
      data-button-spacing={model?.buttonSpacing}
      data-priority-placement={top.length && bottom.length ? priorityPlacement : undefined}
      aria-label={t('workspace.ribbon')}
      data-revision={model?.revision}
      onKeyDown={(e) => {
        onButtonGroupKeyDown(e);
        if (e.defaultPrevented) return;
        if (embedded || e.key !== 'Tab') return;
        const buttons = [
          ...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
        ];
        if (e.target === (e.shiftKey ? buttons[0] : buttons.at(-1))) {
          e.preventDefault();
          void api.focusHost(e.shiftKey ? 'before' : 'after');
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (model && model.contextActionEnabled !== false) invoke(model.contextActionId);
      }}
    >
      {[
        { placement: 'top', items: top, list: topList, label: t('workspace.ribbonTop') },
        {
          placement: 'bottom',
          items: bottom,
          list: bottomList,
          label: t('workspace.ribbonBottom'),
        },
      ].map(({ placement, items, list, label }) => (
        <div
          key={placement}
          className={`ribbon-buttons ribbon-${placement}`}
          role="group"
          aria-label={label}
          hidden={items.length === 0}
          onScroll={invalidateAnchor}
        >
          <div ref={list} className="ribbon-button-list">
            {items.map(item)}
          </div>
        </div>
      ))}
      {error && (
        <button
          className="error"
          title={error}
          onClick={() => setError('')}
          aria-label={t('workspace.operationError')}
        >
          !
        </button>
      )}
    </aside>
  );
}
