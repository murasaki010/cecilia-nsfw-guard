import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { type CSSProperties, type ReactNode, useMemo } from 'react';

import { computeBlurVisuals, isMediaProtected, readMediaPrivacyConfig } from './config.ts';

export interface MediaPrivacyBoxProps {
  ctx: RendererExtensionContext;
  groupId: string | undefined;
  senderId: string | undefined;
  inline?: boolean;
  renderDefault: () => ReactNode;
}

export function MediaPrivacyBox({ ctx, groupId, senderId, inline = false, renderDefault }: MediaPrivacyBoxProps) {
  const rawConfig = ctx.config.useConfig();
  const config = useMemo(() => readMediaPrivacyConfig(rawConfig), [rawConfig]);
  if (!isMediaProtected(config, groupId, senderId)) {
    return <>{renderDefault()}</>;
  }

  const visuals = computeBlurVisuals(config.blurStrength);
  const boxStyle = {
    '--mp-blur': `${visuals.blurPx}px`,
    '--mp-scale': String(visuals.edgeScale),
  } as CSSProperties;

  return (
    <span
      className={`mp-box ${inline ? 'mp-box--inline' : 'mp-box--standalone'}`}
      data-mp-blurred="true"
      style={boxStyle}
    >
      <span className="mp-media-host">{renderDefault()}</span>
    </span>
  );
}
