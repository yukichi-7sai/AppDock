import { applicationRoot, distributedResources } from '../../platform/paths';
import path from 'node:path';
import { readTranslationFiles } from './translation-files';

const root = applicationRoot;
const seed = path.join(distributedResources(root), 'translations/appdock.json');
const profile = process.argv.find(
  (arg) => arg.startsWith('--test-profile=') || arg.startsWith('--smoke-dir='),
);
const workerDirectory = process.argv.find((arg) => arg.startsWith('--appdock-translations='));
export const translationDirectory = workerDirectory
  ? workerDirectory.slice('--appdock-translations='.length)
  : profile
    ? path.resolve(profile.slice(profile.indexOf('=') + 1), 'translations')
    : path.dirname(seed);
export const hostResources = readTranslationFiles(translationDirectory, seed, !workerDirectory);
const initialLanguage =
  process.argv
    .find((arg) => arg.startsWith('--appdock-language='))
    ?.slice('--appdock-language='.length) ?? 'ja';
export let readHostLanguage = () => initialLanguage;
export function configureHostLanguage(read: () => string) {
  readHostLanguage = read;
}
