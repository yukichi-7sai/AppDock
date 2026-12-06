import { localizedMetadata } from './translation-metadata';
import { hostText } from './i18n';

export const mouseClickButtons = ['left', 'right', 'middle', 'x1', 'x2'] as const;
export type MouseClickButton = (typeof mouseClickButtons)[number];
export function mouseClickButton(id: string): MouseClickButton | undefined {
  return mouseClickButtons.find((button) => id === `appdock.mouse.click.${button}`);
}
export const mouseClickCommands = localizedMetadata(() =>
  mouseClickButtons.map((button) => ({
    id: `appdock.mouse.click.${button}`,
    title: hostText(`commands.mouseClick.${button}`),
    description: hostText('commands.mouseClick.description'),
    category: hostText('commands.category.input'),
    extension: hostText('corePlugins.windowsDesktop'),
    available: true,
  })),
);
