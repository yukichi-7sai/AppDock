import { localizedMetadata } from '../../shared/translation-metadata';
import { hostText } from '../../shared/i18n';
import { useHostTranslation } from '../HostTranslation';
import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import type { UiCommand } from '../../shared/commands';
import { Icon, type IconName } from '../../shared/ui-icons';
import { CommandProviderFilter } from './CommandProviderFilter';
import { PageNavigationLink } from './PageNavigationLink';

export const commandSettingsPages = localizedMetadata(
  () =>
    [
      {
        id: 'command-triggers',
        title: hostText('settings.commandTriggers.title'),
        icon: 'bolt',
      },
    ] as const satisfies { id: string; title: string; icon: IconName }[],
);
export type CommandSettingsPage = (typeof commandSettingsPages)[number]['id'] | `applet:${string}`;
export type CommandSettingsTarget = {
  page: CommandSettingsPage;
  id: string;
  title: string;
  request: number;
  providerSettings?: UiCommand['providerSettings'];
};
export const CommandSettingsNavigation = createContext<{
  page: string;
  assignments: {
    shortcuts: ReadonlySet<string>;
    gestures: ReadonlySet<string>;
    'touchpad-gestures': ReadonlySet<string>;
  };
  target?: CommandSettingsTarget;
  open(
    page: CommandSettingsPage,
    command: Pick<UiCommand, 'id' | 'title' | 'providerSettings'>,
  ): void | Promise<unknown>;
  clear(): void;
} | null>(null);
export function useCommandSettingsTarget() {
  return useContext(CommandSettingsNavigation)?.target;
}
export function CommandTargetFilter() {
  const navigation = useContext(CommandSettingsNavigation);
  const root = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (navigation?.target) root.current?.scrollIntoView({ block: 'nearest' });
  }, [navigation?.target?.request]);
  return navigation?.target ? (
    <CommandProviderFilter ref={root} title={navigation.target.title} onClear={navigation.clear} />
  ) : null;
}
export function CommandSettingsLinks({
  command,
}: {
  command: Pick<UiCommand, 'id' | 'title' | 'customDefinitionId' | 'providerSettings'>;
}) {
  const { t: translate } = useHostTranslation();
  const navigation = useContext(CommandSettingsNavigation);
  if (!navigation) return null;
  return (
    <div
      className="command-settings-links"
      role="group"
      aria-label={translate('settings.commandSettingsNavigation.target', { title: command.title })}
    >
      {[
        ...commandSettingsPages,
        ...(command.providerSettings
          ? [
              {
                id: command.providerSettings.page,
                title: translate('services.providers.editCommand'),
                icon: undefined,
              },
            ]
          : []),
      ]
        .filter((page) => page.id !== navigation.page)
        .map((page) => {
          const assigned = Object.values(navigation.assignments).some((ids) => ids.has(command.id));
          return (
            <PageNavigationLink
              key={page.id}
              kind="setting"
              icon={page.icon}
              scopeKey={`${page.id}:${command.id}`}
              title={`${page.title}${assigned ? translate('settings.commandSettingsNavigation.assigned') : ''}`}
              label={translate('settings.commandSettingsNavigation.open', {
                title: command.title,
                title2: page.title,
              })}
              aria-description={
                assigned ? translate('settings.commandSettingsNavigation.assignedHint') : undefined
              }
              data-assigned={assigned}
              data-testid={`command-settings:${command.id}:${page.id}`}
              onOpen={() => navigation.open(page.id, command)}
            >
              {page.title}
              {assigned && (
                <>
                  {' '}
                  <Icon name="check" size={12} />
                </>
              )}
            </PageNavigationLink>
          );
        })}
    </div>
  );
}
