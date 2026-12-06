import { highlight } from './highlight';
import type { SpaceCodeLanguage } from '../../../shared/space-text-formats';
import type { SpaceCodeHighlight } from '../../../shared/space-code-highlight';

self.onmessage = async ({
  data,
}: MessageEvent<{ id: number; source: string; language: SpaceCodeLanguage }>) => {
  try {
    const tokens = await highlight(data.source, data.language);
    const palette: SpaceCodeHighlight['palette'] = [];
    const styles = new Map<string, number>();
    const lines = tokens.map((line) => {
      const runs: number[] = [];
      let column = 0;
      for (const token of line) {
        if (!token.content.length) continue;
        const css = token.htmlStyle as Record<string, string> | undefined;
        const key = JSON.stringify(css ?? {});
        let index = styles.get(key);
        if (index === undefined) {
          index = palette.length;
          styles.set(key, index);
          palette.push(css ?? {});
        }
        column += token.content.length;
        if (runs.length && runs.at(-1) === index) runs[runs.length - 2] = column;
        else runs.push(column, index);
      }
      return runs;
    });
    self.postMessage({ id: data.id, value: { palette, lines } satisfies SpaceCodeHighlight });
  } catch {
    self.postMessage({ id: data.id });
  }
};
