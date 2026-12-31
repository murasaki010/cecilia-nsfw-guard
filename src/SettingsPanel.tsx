import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Separator, Stack, TextField } from '@acidify/cecilia-plugin-sdk/ui';
import { useQuery } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useRef, useState } from 'react';

import {
  addTarget,
  computeBlurVisuals,
  MAX_BLUR_STRENGTH,
  MIN_BLUR_STRENGTH,
  type ManagedTarget,
  type MediaPrivacyConfig,
  readMediaPrivacyConfig,
  removeTarget,
} from './config.ts';
import { loadContactNameCatalog, resolveGroupName, resolveUserName } from './contacts.ts';

function encodeSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PREVIEW_IMAGE_SRC = encodeSvgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 240">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b82f6"/>
        <stop offset="55%" stop-color="#f97316"/>
        <stop offset="100%" stop-color="#fde047"/>
      </linearGradient>
    </defs>
    <rect width="360" height="240" fill="url(#sky)"/>
    <circle cx="275" cy="70" r="32" fill="#fffbeb" opacity="0.92"/>
    <path d="M0 175 L82 95 L155 155 L230 78 L360 170 L360 240 L0 240 Z" fill="#1e293b"/>
    <path d="M0 198 L108 134 L195 186 L288 122 L360 185 L360 240 L0 240 Z" fill="#334155"/>
    <rect y="196" width="360" height="44" fill="#0f172a" opacity="0.88"/>
    <rect x="24" y="20" width="94" height="24" rx="12" fill="#0f172a" opacity="0.55"/>
    <text x="71" y="36" text-anchor="middle" fill="#ffffff" font-size="12" font-family="sans-serif" font-weight="600">IMG_0428</text>
  </svg>`,
);

type ManageTab = 'groups' | 'users';

export interface SettingsPanelProps {
  ctx: RendererExtensionContext;
  config: Record<string, unknown>;
  updateConfig: (patch: Record<string, unknown>) => Promise<void>;
}

export function SettingsPanel({ ctx, config, updateConfig }: SettingsPanelProps) {
  const persisted = readMediaPrivacyConfig(config);
  const [draftBlur, setDraftBlur] = useState(persisted.blurStrength);
  const [activeTab, setActiveTab] = useState<ManageTab>('groups');
  const [inputId, setInputId] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const userIdsKey = persisted.enabledUsers.map((item) => item.id).join(',');
  const groupIdsKey = persisted.enabledGroups.map((item) => item.id).join(',');

  const catalogQuery = useQuery({
    queryKey: ['ext', ctx.id, 'contact-names', groupIdsKey, userIdsKey],
    queryFn: () =>
      loadContactNameCatalog(ctx, {
        unresolvedUserIds: persisted.enabledUsers.map((item) => item.id),
        preferredGroupIds: persisted.enabledGroups.map((item) => item.id),
      }),
    staleTime: 30_000,
  });

  const groupNames = catalogQuery.data?.groups;
  const userNames = catalogQuery.data?.users;

  useEffect(() => {
    setDraftBlur(persisted.blurStrength);
  }, [persisted.blurStrength]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    };
  }, []);

  // Backfill empty stored names once contacts resolve so nicknames remain visible even when offline.
  useEffect(() => {
    if (!groupNames || !userNames) return;
    let groupsChanged = false;
    const nextGroups = persisted.enabledGroups.map((item) => {
      const live = groupNames.get(item.id);
      if (live && live !== item.name) {
        groupsChanged = true;
        return { ...item, name: live };
      }
      return item;
    });
    let usersChanged = false;
    const nextUsers = persisted.enabledUsers.map((item) => {
      const live = userNames.get(item.id);
      if (live && live !== item.name) {
        usersChanged = true;
        return { ...item, name: live };
      }
      return item;
    });
    if (groupsChanged || usersChanged) {
      void updateConfig({
        ...(groupsChanged ? { enabledGroups: nextGroups } : {}),
        ...(usersChanged ? { enabledUsers: nextUsers } : {}),
      }).catch(() => {});
    }
  }, [groupNames, userNames, persisted.enabledGroups, persisted.enabledUsers, updateConfig]);

  const persistPatch = (patch: Partial<MediaPrivacyConfig>) => {
    void updateConfig(patch).catch(() => {});
  };

  const scheduleCommit = (patch: Partial<MediaPrivacyConfig>) => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    commitTimerRef.current = setTimeout(() => {
      persistPatch(patch);
    }, 120);
  };

  const visuals = computeBlurVisuals(draftBlur);
  const blurredStyle = {
    '--mp-blur': `${visuals.blurPx}px`,
    '--mp-scale': String(visuals.edgeScale),
  } as CSSProperties;

  const isGroups = activeTab === 'groups';
  const currentList: readonly ManagedTarget[] = isGroups ? persisted.enabledGroups : persisted.enabledUsers;

  const handleAdd = async () => {
    const trimmed = inputId.trim();
    if (!trimmed || adding) return;
    if (!/^\d{5,15}$/.test(trimmed)) {
      setInputError(isGroups ? '请输入正确的 QQ 群号' : '请输入正确的 QQ 号');
      return;
    }
    setInputError(undefined);
    setAdding(true);
    try {
      const uin = Number(trimmed);
      const activeChat = ctx.workspace.getActiveChat();
      const activeGroupUin = activeChat?.peer.scene === 'group' ? activeChat.peer.uin : undefined;
      const resolvedName = isGroups
        ? (groupNames?.get(trimmed) ?? (await resolveGroupName(ctx, uin)))
        : (userNames?.get(trimmed) ??
            (await resolveUserName(ctx, uin, activeGroupUin !== undefined ? { groupUin: activeGroupUin } : undefined)));

      const { nextList, added } = addTarget(currentList, { id: trimmed, name: resolvedName });
      if (!added) {
        setInputId('');
        return;
      }
      persistPatch(isGroups ? { enabledGroups: nextList } : { enabledUsers: nextList });
      setInputId('');
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = (id: string) => {
    const nextList = removeTarget(currentList, id);
    persistPatch(isGroups ? { enabledGroups: nextList } : { enabledUsers: nextList });
  };

  return (
    <Stack gap="md" className="mp-settings">
      {/* Frameless side-by-side comparison */}
      <div className="mp-preview-compare">
        <div className="mp-preview-col">
          <div className="mp-preview-img">
            <img src={PREVIEW_IMAGE_SRC} alt="原图" draggable={false} />
          </div>
          <span className="mp-preview-caption">原图</span>
        </div>

        <div className="mp-preview-col">
          <div className="mp-preview-img mp-preview-img--blurred" style={blurredStyle}>
            <img src={PREVIEW_IMAGE_SRC} alt="模糊效果" draggable={false} />
          </div>
          <span className="mp-preview-caption">模糊</span>
        </div>
      </div>

      {/* Single blur slider */}
      <div className="mp-slider-block">
        <div className="mp-slider-header">
          <label htmlFor="mp-blur-strength" className="mp-slider-label">
            模糊程度
          </label>
          <span className="mp-slider-value">{draftBlur}%</span>
        </div>
        <input
          id="mp-blur-strength"
          type="range"
          className="mp-range"
          min={MIN_BLUR_STRENGTH}
          max={MAX_BLUR_STRENGTH}
          step={1}
          value={draftBlur}
          onChange={(event) => {
            const next = Number(event.target.value);
            setDraftBlur(next);
            scheduleCommit({ blurStrength: next });
          }}
          onPointerUp={() => persistPatch({ blurStrength: draftBlur })}
        />
      </div>

      <Separator />

      {/* Managed groups & users */}
      <div className="mp-manage">
        <div className="mp-manage-header">
          <span className="mp-manage-title">已开启 NSFW 防护</span>
          <div className="mp-seg" role="tablist" aria-label="防护对象分类">
            <button
              type="button"
              role="tab"
              aria-selected={isGroups}
              className={`mp-seg-btn ${isGroups ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab('groups');
                setInputId('');
                setInputError(undefined);
              }}
            >
              群聊 ({persisted.enabledGroups.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isGroups}
              className={`mp-seg-btn ${!isGroups ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab('users');
                setInputId('');
                setInputError(undefined);
              }}
            >
              用户 ({persisted.enabledUsers.length})
            </button>
          </div>
        </div>

        <div className="mp-add-row">
          <TextField
            value={inputId}
            onChange={(value) => {
              setInputId(value);
              if (inputError) setInputError(undefined);
            }}
            placeholder={isGroups ? '输入群号添加…' : '输入 QQ 号添加…'}
            isInvalid={Boolean(inputError)}
            errorMessage={inputError}
            monospace
            className="mp-add-input"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleAdd();
              }
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            isDisabled={!inputId.trim()}
            isPending={adding}
            onPress={() => void handleAdd()}
          >
            添加
          </Button>
        </div>

        {currentList.length === 0 ? (
          <p className="mp-empty">
            {isGroups
              ? '暂未开启任何群聊，可在群聊右上角点击图标或在会话列表右键开启'
              : '暂未开启任何用户，可点击对方头像卡片选择「NSFW 开启」'}
          </p>
        ) : (
          <ul className="mp-target-list">
            {currentList.map((item) => {
              const liveName = isGroups ? groupNames?.get(item.id) : userNames?.get(item.id);
              const displayName = liveName || item.name;
              return (
                <li key={item.id} className="mp-target-row">
                  <div className="mp-target-meta">
                    <span className="mp-target-name">{displayName || item.id}</span>
                    {displayName && <span className="mp-target-id">{item.id}</span>}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => handleRemove(item.id)}
                    aria-label={`移除 ${displayName || item.id}`}
                  >
                    移除
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Stack>
  );
}
