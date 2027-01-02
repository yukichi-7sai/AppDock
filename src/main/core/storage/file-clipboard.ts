import { clipboard, ClipboardItem } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hostText } from '../../../shared/i18n';
import { logFailureDiagnostic } from '../logging/failure-diagnostics';

// Electron maps this clipboard format to the platform's copied files.
const fileList = 'text/uri-list';

function clipboardError(error: unknown) {
  logFailureDiagnostic('gestures', 'file-clipboard', error, { level: 'debug' });
  return Error(hostText('gestureAssignments.fileClipboardFailed'));
}

export const fileClipboard = {
  async readSingleFile(): Promise<string | undefined> {
    let uris: string[];
    try {
      const items = (await clipboard.read()).filter((item) => item.types.includes(fileList));
      if (items.length !== 1) return;
      const list = await items[0].getType(fileList);
      uris = (await list.text()).split(/\r?\n/).filter((line) => line && !line.startsWith('#'));
    } catch (error) {
      throw clipboardError(error);
    }
    if (uris.length !== 1 || !uris[0].startsWith('file://')) return;
    try {
      return fileURLToPath(uris[0]);
    } catch {
      return undefined;
    }
  },

  async copyFile(file: string) {
    try {
      const uri = new Blob([pathToFileURL(file).href], { type: fileList });
      await clipboard.write([new ClipboardItem({ [fileList]: uri })]);
    } catch (error) {
      throw clipboardError(error);
    }
  },
};
