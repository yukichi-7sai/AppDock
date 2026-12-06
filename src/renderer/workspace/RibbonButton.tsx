import { useEffect, useState } from 'react';
import type { RibbonView } from '../../shared/workspace-ui';
import { Icon, type IconName } from '../../shared/ui-icons';

export function AssetGlyph({
  assetId,
  asset,
  fallback,
}: {
  assetId?: string;
  asset(id: string): Promise<{ dataUrl: string; monochrome?: boolean }>;
  fallback: import('react').ReactNode;
}) {
  const [url, setUrl] = useState('');
  const [monochrome, setMonochrome] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl('');
    if (assetId)
      void asset(assetId)
        .then((value) => {
          if (live) {
            setUrl(value.dataUrl);
            setMonochrome(value.monochrome === true);
          }
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [assetId]);
  return url ? (
    monochrome ? (
      <span
        className="ribbon-svg-icon"
        aria-hidden="true"
        style={{ maskImage: 'url("' + url + '")' }}
      />
    ) : (
      <img src={url} alt="" />
    )
  ) : (
    fallback
  );
}

export function RibbonIcon({
  item,
  asset,
}: {
  item: RibbonView['items'][number];
  asset(id: string): Promise<{ dataUrl: string; monochrome?: boolean }>;
}) {
  return (
    <>
      <span className={`ribbon-icon${item.icon.text ? ' avatar' : ''}`}>
        <AssetGlyph
          assetId={item.icon.assetId}
          asset={asset}
          fallback={item.icon.text || <Icon name={item.icon.name as IconName} size={21} />}
        />
        {item.badge && (
          <span aria-hidden="true" className={`ribbon-badge ${item.badge.kind}`}>
            {item.badge.text}
          </span>
        )}
      </span>
      {!(item.hideLabel ?? item.iconOnly) && <span className="rail-label">{item.title}</span>}
    </>
  );
}
export const ribbonLabel = (item: RibbonView['items'][number]) =>
  item.title + (item.badge ? `、${item.badge.description}` : '');
