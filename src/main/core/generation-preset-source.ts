import path from 'node:path';
import { readGenerationPresetDirectory, parseGenerationPreset } from './generation-preset-files';
import type { GenerationPresetDefinition } from '../../shared/generation-presets';

const root = path.resolve(__dirname, '../../../..');
const packaged = path.basename(root) === 'app.asar';
const distributedDirectory = packaged
  ? path.resolve(path.dirname(root), '../configs/generation-presets')
  : path.join(root, 'resources/configs/generation-presets');
const profile = process.argv.find(
  (arg) => arg.startsWith('--test-profile=') || arg.startsWith('--smoke-dir='),
);
export const generationPresetDirectory = profile
  ? path.resolve(profile.slice(profile.indexOf('=') + 1), 'configs/generation-presets')
  : distributedDirectory;
export const generationPresetProblems: string[] = [];
function read(directory: string, fallback: GenerationPresetDefinition[], optional = false) {
  try {
    return readGenerationPresetDirectory(
      directory,
      (detail) => generationPresetProblems.push(detail),
      packaged && directory === distributedDirectory,
    );
  } catch (error) {
    if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT')
      generationPresetProblems.push('Preset directory unavailable: ' + directory);
    return structuredClone(fallback);
  }
}
const bundled: GenerationPresetDefinition[] =
  require('../../shared/generation-preset-defaults.json').map(parseGenerationPreset);
const distributed = read(distributedDirectory, bundled);
export const generationPresetDefinitions = profile
  ? read(generationPresetDirectory, distributed, true)
  : distributed;
