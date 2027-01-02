import fs from 'node:fs';
import {
  createFactorySettings,
  parseSettings,
  setStartupSettingsDefaults,
} from '../../../shared/settings-schema';
import { withoutGenerationSettings } from '../../core-plugins/generation-ai/generation-settings';
import { parseCorePluginSettings } from '../../../shared/core-plugins/catalog';

let corePluginDefaults = parseCorePluginSettings(undefined);
export const startupCorePluginDefaults = () => corePluginDefaults;

function readCorePluginDefaults(raw: unknown) {
  return parseCorePluginSettings((raw as { corePlugins?: unknown } | null)?.corePlugins);
}

export function loadStartupSettingsDefaults(file: string): string | undefined {
  const bundled = require('../../../shared/settings.defaults.json');
  const embedded = parseSettings(bundled, createFactorySettings());
  const bundledPlugins = readCorePluginDefaults(bundled);
  let selected = embedded;
  corePluginDefaults = bundledPlugins;
  let problem: string | undefined;
  let stage = 'read';
  try {
    const bytes = fs.readFileSync(file);
    stage = 'JSON';
    const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    stage = 'schema';
    const plugins = readCorePluginDefaults(raw);
    selected = parseSettings(withoutGenerationSettings(raw), embedded);
    corePluginDefaults = { ...bundledPlugins, ...plugins };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    problem = stage === 'read' && code ? `${stage}/${code}` : stage;
  }
  setStartupSettingsDefaults(selected);
  return problem;
}
