export const markdownSuffixes = ['md', 'markdown'] as const;

const languages = {
  typescript: ['ts', 'mts', 'cts'],
  tsx: ['tsx'],
  javascript: ['js', 'mjs', 'cjs'],
  jsx: ['jsx'],
  json: ['json'],
  jsonc: ['jsonc'],
  html: ['html', 'htm'],
  css: ['css'],
  markdown: markdownSuffixes,
  yaml: ['yaml', 'yml'],
  python: ['py'],
  csharp: ['cs'],
  powershell: ['ps1', 'psm1', 'psd1'],
  shellscript: ['sh', 'bash'],
  xml: ['xml', 'xaml', 'csproj'],
} as const;
export type SpaceCodeLanguage = keyof typeof languages;
export const codeSuffixes = ['txt', 'log', ...Object.values(languages).flat()];
const languageNames = new Map<string, SpaceCodeLanguage>();
for (const language of Object.keys(languages) as SpaceCodeLanguage[]) {
  languageNames.set(language, language);
  for (const suffix of languages[language]) languageNames.set(suffix, language);
}
languageNames.set('c#', 'csharp');
languageNames.set('pwsh', 'powershell');
languageNames.set('shell', 'shellscript');

export const spaceCodeLanguage = (name: string) => languageNames.get(name.toLowerCase());
