import { spawn } from 'node:child_process';
import { validFontFamily, type InstalledFontFamily } from '../../../shared/display-fonts';
import { observeNativeStderr } from '../../core/logging/failure-diagnostics';

export function readInstalledFonts(executable: string, signal: AbortSignal) {
  return new Promise<InstalledFontFamily[]>((resolve, reject) => {
    const child = spawn(executable, ['--list-fonts'], {
      signal,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    observeNativeStderr(child.stderr, 'windows-desktop', 'windows-desktop');
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.once('error', reject);
    child.once('close', (exitCode, signal) => {
      if (exitCode !== 0) {
        reject(Object.assign(Error('NATIVE_EXIT'), { code: 'NATIVE_EXIT', exitCode, signal }));
        return;
      }
      try {
        const families: unknown = JSON.parse(output);
        if (!Array.isArray(families) || !families.every(isInstalledFontFamily))
          throw Error('Invalid installed font list');
        resolve(families);
      } catch (error) {
        reject(error);
      }
    });
  });
}

function isInstalledFontFamily(value: unknown): value is InstalledFontFamily {
  if (!value || typeof value !== 'object') return false;
  const { name, monospace } = value as Partial<InstalledFontFamily>;
  return validFontFamily(name) && !!name && typeof monospace === 'boolean';
}
