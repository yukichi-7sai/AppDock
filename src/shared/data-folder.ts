export type DataFolderMode = 'portable' | 'roaming' | 'custom';
export type DataFolderChoice = { mode: 'portable' | 'roaming' } | { mode: 'custom'; path: string };

export interface DataFolderInfo {
  mode: DataFolderMode;
  path: string;
  canChange: boolean;
}

export interface DataFolderPlan {
  id: string;
  path: string;
  action: 'copy' | 'use' | 'same';
  backupPath?: string;
}

// The default data folder already lives in appData on non-Windows desktops.
export function dataFolderModes(platform: string): readonly DataFolderMode[] {
  return platform === 'win32' ? ['portable', 'roaming', 'custom'] : ['portable', 'custom'];
}
