import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { McpToolModuleState } from '../../shared/mcp-tool-modules';
import { useHostTranslation } from '../HostTranslation';
import { trackPopoverPosition } from '../ui/popover/position';
import './published-tools.css';

export function PublishedToolsPopover({
  module,
  error,
}: {
  module: McpToolModuleState;
  error?: string;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const tools = module.publishedTools;
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current!;
    const position = trackPopoverPosition(trigger.current!, panel, {
      constrainToSide: true,
      onUnavailable: () => {
        if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
      },
    });
    if (!position.active) return;
    panel.focus({ preventScroll: true });
    return () => position.dispose();
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="settings-name-link"
        aria-label={t('settings.mcpToolModules.inspect', { module: module.title })}
        aria-haspopup="dialog"
        aria-expanded={open}
        popoverTarget={id}
      >
        {module.title}
      </button>
      {createPortal(
        <div
          id={id}
          ref={popup}
          className="published-tools-popover"
          role="dialog"
          aria-label={t('settings.mcpToolModules.published')}
          popover="auto"
          tabIndex={-1}
          onToggle={(event) => setOpen(event.currentTarget.matches(':popover-open'))}
        >
          {open && (
            <>
              <div className="published-tools-heading">
                <strong>{t('settings.mcpToolModules.published')}</strong>
                <span>{t('settings.mcpToolModules.count', { count: tools.length })}</span>
              </div>
              {tools.length ? (
                <table aria-label={module.title}>
                  <colgroup>
                    <col className="published-tool-name-column" />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">{t('settings.mcpToolModules.toolName')}</th>
                      <th scope="col">{t('settings.mcpToolModules.toolDescription')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tools.map((tool) => (
                      <tr key={tool.name}>
                        <th scope="row">
                          <div className="published-tool-name">
                            <code>{tool.name}</code>
                            <span>{tool.access}</span>
                          </div>
                          {tool.title && tool.title !== tool.name && <small>{tool.title}</small>}
                        </th>
                        <td>{tool.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>
                  {error ||
                    (!module.enabled
                      ? t('settings.mcpToolModules.off', { module: module.title })
                      : !module.available
                        ? t('settings.mcpToolModules.providerUnavailable')
                        : t('settings.mcpToolModules.noReceiver'))}
                </p>
              )}
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
