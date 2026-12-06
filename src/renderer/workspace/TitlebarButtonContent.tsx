import { Icon, type IconName } from '../../shared/ui-icons';
import type { TitlebarVisual, TitlebarApi } from '../../shared/window-bars';
import { AssetGlyph } from './RibbonButton';
import './titlebar-button-content.css';

export function TitlebarButtonContent({
  item,
  fallback,
  asset,
}: {
  item: TitlebarVisual & { title: string };
  fallback: IconName;
  asset: TitlebarApi['asset'];
}) {
  return (
    <>
      {item.displayStyle !== 'text' && (
        <span aria-hidden="true" className="titlebar-item-icon">
          <AssetGlyph
            assetId={item.assetId}
            asset={asset}
            fallback={<Icon name={item.icon ?? item.defaultIcon ?? fallback} size={17} />}
          />
        </span>
      )}
      {item.displayStyle !== 'icon' && <span className="titlebar-item-label">{item.title}</span>}
    </>
  );
}
