import { createHighlighterCore } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import dark from '@shikijs/themes/dark-plus';
import light from '@shikijs/themes/light-plus';
import type { SpaceCodeLanguage } from '../../../shared/space-text-formats';

const grammars = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  json: () => import('@shikijs/langs/json'),
  jsonc: () => import('@shikijs/langs/jsonc'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  markdown: () => import('@shikijs/langs/markdown'),
  yaml: () => import('@shikijs/langs/yaml'),
  python: () => import('@shikijs/langs/python'),
  csharp: () => import('@shikijs/langs/csharp'),
  powershell: () => import('@shikijs/langs/powershell'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  xml: () => import('@shikijs/langs/xml'),
} satisfies Record<SpaceCodeLanguage, unknown>;

const instance = createHighlighterCore({
  themes: [light, dark],
  langs: [],
  engine: createJavaScriptRegexEngine(),
});
const loading = new Map<SpaceCodeLanguage, Promise<void>>();
export async function highlight(source: string, lang: SpaceCodeLanguage) {
  const highlighter = await instance;
  if (!highlighter.getLoadedLanguages().includes(lang)) {
    let pending = loading.get(lang);
    if (!pending) {
      pending = grammars[lang]()
        .then(({ default: registration }) => highlighter.loadLanguage(registration))
        .finally(() => loading.delete(lang));
      loading.set(lang, pending);
    }
    await pending;
  }
  return highlighter.codeToTokens(source, {
    lang,
    themes: { light: 'light-plus', dark: 'dark-plus' },
    defaultColor: false,
  }).tokens;
}
