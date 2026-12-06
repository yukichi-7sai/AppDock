import { createRoot } from 'react-dom/client';
import { HostTranslationProvider } from '../HostTranslation';
import { Ribbon } from './Ribbon';
import { OverlayApp } from './OverlayApp';
import './standalone.css';
createRoot(document.getElementById('root')!).render(
  <HostTranslationProvider>
    {window.appdockOverlay ? <OverlayApp /> : <Ribbon />}
  </HostTranslationProvider>,
);
