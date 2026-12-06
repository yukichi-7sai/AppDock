import { useState } from 'react';
import type { ExtensionSnapshot } from '../../shared/contracts';
import { Icon } from '../../shared/ui-icons';
import './applet-icon.css';

type AppletIconProps = {
  applet: Pick<ExtensionSnapshot, 'icon' | 'iconImageUrl'>;
  size: number;
};

function BundledIcon({ url, applet, size }: AppletIconProps & { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Icon name={applet.icon ?? 'extensions'} size={size} />;
  return (
    <img className="applet-icon-image" src={url} alt="" draggable={false}
      width={size} height={size} onError={() => setFailed(true)} />
  );
}

export function AppletIcon({ applet, size }: AppletIconProps) {
  return applet.iconImageUrl
    ? <BundledIcon key={applet.iconImageUrl} url={applet.iconImageUrl} applet={applet} size={size} />
    : <Icon name={applet.icon ?? 'extensions'} size={size} />;
}
