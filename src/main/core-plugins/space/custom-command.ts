import { hostText } from '../../../shared/i18n';
import { spaceWorkViewName, type SpaceWorkViewDefinition } from '../../../shared/space';
import type { InputInvocation } from '../../core/commands/command-contexts';
import type { CustomCommandService } from '../../core/commands/custom-commands';
import type { CorePlugins } from '../core-plugins';

export function registerSpaceWorkViewCommand(
  commands: CustomCommandService,
  plugins: CorePlugins,
  definitions: () => SpaceWorkViewDefinition[],
  open: (id: string, destination: 'main' | 'newWindow', context: InputInvocation) => Promise<void>,
) {
  let previous: SpaceWorkViewDefinition[] | undefined;
  let visible = new Map<string, SpaceWorkViewDefinition>();
  let availability = '';
  function views() {
    const current = definitions();
    if (current !== previous) {
      previous = current;
      visible = new Map(current.filter((item) => item.visible).map((item) => [item.id, item]));
      availability = JSON.stringify([...visible.keys()]);
    }
    return visible;
  }
  const problem = (config: Record<string, unknown>) =>
    typeof config.viewId === 'string' && views().has(config.viewId) ? null : hostText('space.workViews.unavailable');
  commands.registerHost(
    () => ({
      id: 'appdock.space.openWorkView', title: hostText('space.workViews.openCommand'), configVersion: 1,
      configSchema: {
        type: 'object', additionalProperties: false, required: ['viewId', 'destination'],
        properties: {
          viewId: { type: 'string', minLength: 1 },
          destination: { type: 'string', enum: ['main', 'newWindow'] },
        },
      },
      fields: [
        { key: 'viewId', title: hostText('space.workViews.title'), type: 'string' },
        { key: 'destination', title: hostText('space.workViews.destination'), type: 'select', default: 'main',
          options: [
            { value: 'main', label: hostText('space.workViews.openMain') },
            { value: 'newWindow', label: hostText('space.workViews.openWindow') },
          ] },
      ],
    }),
    async (config, context) => {
      await open(config.viewId as string, config.destination as 'main' | 'newWindow', context);
      return { opened: true };
    },
    {
      validateConfig: problem, unavailableReason: problem,
      stateVersion: () => { views(); return availability; },
      editorChoices: (key) => key === 'viewId'
        ? Array.from(views().values(), (item) => ({ value: item.id, label: spaceWorkViewName(item, hostText) }))
        : undefined,
    },
    { id: 'space', plugins },
  );
}
