import { app, dialog, Menu, MenuItem } from 'electron';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { hostText } from '../../../shared/i18n';
import { check, stage, updateTarget } from './update';
import { repository } from './github-update';

type Preferences = { folder: string; automatic: boolean; github?: true };
type Options = {
  trial?: string;
  local: string;
  quit: (start: () => Promise<void>) => Promise<boolean>;
  report: (stage: string) => void;
};

export async function configureUpdates({ trial, local, quit, report }: Options) {
  const target = updateTarget(process.execPath, app.getPath('home'), trial, process.argv);
  if (!target) return;
  const { parent, args } = target;
  const session = process.env.APPDOCK_MAC_UPDATE;
  delete process.env.APPDOCK_MAC_UPDATE;
  if (session === 'failed') report('rollback');
  if (session && /^\.appdock-update-[A-Za-z0-9]{6}$/.test(session)) {
    await fs.writeFile(path.join(parent, session, 'ready'), String(process.pid), { flag: 'wx' });
  }
  const config = path.join(local, 'mac-update.json');
  let prefs: Preferences = { folder: '', automatic: false };
  try {
    const value = JSON.parse(await fs.readFile(config, 'utf8'));
    if (
      typeof value.folder === 'string' &&
      (path.isAbsolute(value.folder) || (value.github === true && !value.folder))
    )
      prefs = {
        folder: value.folder,
        automatic: value.automatic === true,
        ...(value.github === true ? { github: true as const } : {}),
      };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') report('preferences');
  }
  const menu = Menu.getApplicationMenu()!;
  let busy = false;
  const automatic = new MenuItem({
    id: 'mac-update-auto',
    type: 'checkbox',
    checked: prefs.automatic,
    label: hostText('macUpdate.auto'),
    click: (item) =>
      void perform(async () => {
        if (prefs.github) return save({ ...prefs, automatic: item.checked });
        const folder = prefs.folder || (await choose());
        if (folder) await save({ folder, automatic: item.checked });
      }),
  });
  const github = new MenuItem({
    id: 'mac-update-github',
    type: 'checkbox',
    label: hostText('macUpdate.github'),
    checked: !!prefs.github,
    click: (item) =>
      void perform(async () => {
        if (item.checked) await save({ ...prefs, github: true });
        else {
          const folder = prefs.folder || (await choose());
          if (folder) await save({ folder, automatic: prefs.automatic });
        }
      }),
  });
  const actions = new MenuItem({
    label: hostText('macUpdate.title'),
    submenu: [
      {
        id: 'mac-update-check',
        label: hostText('macUpdate.check'),
        click: () => void perform(() => lookup(true)),
      },
      {
        id: 'mac-update-source',
        label: hostText('macUpdate.source'),
        click: () =>
          void perform(async () => {
            const folder = await choose();
            if (folder) await save({ automatic: prefs.automatic, folder });
          }),
      },
    ],
  });
  actions.submenu!.insert(1, automatic);
  actions.submenu!.insert(2, github);
  menu.items[0].submenu!.insert(1, actions);
  Menu.setApplicationMenu(menu);
  async function choose() {
    const result = await dialog.showOpenDialog({
      title: hostText('macUpdate.source'),
      defaultPath: prefs.folder || undefined,
      properties: ['openDirectory'],
    });
    return result.canceled ? undefined : result.filePaths[0];
  }
  async function save(value: Preferences) {
    const temp = config + '.' + process.pid;
    await fs.writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    await fs.rename(temp, config);
    prefs = value;
  }
  async function perform(operation: () => Promise<void>) {
    if (busy) return;
    busy = true;
    actions.enabled = false;
    try {
      await operation();
    } catch (error) {
      report(
        error instanceof Error &&
          [
            'signature',
            'manifest',
            'archive',
            'identity',
            'architecture',
            'size',
            'network',
            'missing',
            'redirect',
          ].includes(error.message)
          ? error.message
          : 'update',
      );
    } finally {
      busy = false;
      actions.enabled = true;
      automatic.checked = prefs.automatic;
      github.checked = !!prefs.github;
    }
  }
  async function lookup(manual: boolean) {
    if (!prefs.github && !prefs.folder) {
      if (!manual) return;
      const folder = await choose();
      if (!folder) return;
      await save({ ...prefs, folder });
    }
    const key = await fs.readFile(path.join(process.resourcesPath, 'update-public.pem'), 'utf8');
    const source = prefs.github ? { fetcher: globalThis.fetch } : prefs.folder;
    const label = prefs.github ? 'GitHub Releases · ' + repository : prefs.folder;
    const release = await check(source, key, app.getVersion());
    if (!release) {
      if (manual)
        await dialog.showMessageBox({
          message: hostText('macUpdate.latest'),
          detail: app.getVersion(),
        });
      return;
    }
    const result = await dialog.showMessageBox({
      message: hostText('macUpdate.prompt'),
      detail: app.getVersion() + ' → ' + release.version + '\n' + label,
      buttons: [hostText('macUpdate.apply'), hostText('macUpdate.later')],
      defaultId: 1,
      cancelId: 1,
    });
    if (result.response !== 0) return;
    const work = await fs.mkdtemp(path.join(parent, '.appdock-update-'));
    let handedOff = false;
    try {
      await stage(source, release, key, work);
      handedOff = await quit(
        () =>
          new Promise<void>((resolve, reject) => {
            const child = spawn(
              path.join(process.resourcesPath, 'AppDockUpdate'),
              [String(process.pid), path.basename(work), ...args],
              { stdio: 'ignore', detached: true, cwd: parent },
            );
            child.once('error', reject);
            child.once('spawn', () => {
              child.unref();
              resolve();
            });
          }),
      );
    } finally {
      if (!handedOff) await fs.rm(work, { recursive: true, force: true });
    }
  }
  if (!session && prefs.automatic)
    setTimeout(() => {
      if (prefs.automatic) void perform(() => lookup(false));
    }, 10000).unref();
}
