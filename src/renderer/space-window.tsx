import { createRoot } from 'react-dom/client';
import { HostTranslationProvider } from './HostTranslation';
import { SettingsControlsProvider } from './settings-ui/api';
import { SpacePageSlot } from './core-plugins/space';
import './style.css';

const ready = () => document.querySelector<HTMLElement>('.space-page')?.focus({ preventScroll: true });
createRoot(document.getElementById('root')!).render(
  <HostTranslationProvider>
    <SettingsControlsProvider api={window.dock}>
      <main className="host-page-main">
        <SpacePageSlot navigationRequest={0} onReady={ready} />
      </main>
    </SettingsControlsProvider>
  </HostTranslationProvider>,
);
