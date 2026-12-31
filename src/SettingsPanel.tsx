import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Avatar, Button, Separator, Stack, Switch, TextField } from '@acidify/cecilia-plugin-sdk/ui';
import { useQuery } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';

import {
  addGroupRule,
  computeBlurVisuals,
  type GroupFilterMode,
  type GroupNsfwRule,
  isGroupRuleActive,
  MAX_BLUR_STRENGTH,
  MIN_BLUR_STRENGTH,
  type MediaPrivacyConfig,
  readMediaPrivacyConfig,
  removeGroupMember,
  removeGroupRule,
  toggleGroupEnabled,
} from './config.ts';
import { groupAvatarUrl, loadContactNameCatalog, resolveGroupName, userAvatarUrl } from './contacts.ts';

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

export interface SettingsPanelProps {
  ctx: RendererExtensionContext;
  config: Record<string, unknown>;
  updateConfig: (patch: Record<string, unknown>) => Promise<void>;
}

function ruleModeSummary(rule: GroupNsfwRule): string {
  if (!rule.enabled) return '已暂停';
  if (rule.mode === 'blacklist') {
    return rule.blacklist.length > 0 ? `黑名单 · ${rule.blacklist.length} 人` : '黑名单';
  }
  return rule.whitelist.length > 0 ? `白名单 · ${rule.whitelist.length} 人` : '全群模糊';
}

export function SettingsPanel({ ctx, config, updateConfig }: SettingsPanelProps) {
  const persisted = readMediaPrivacyConfig(config);
  const [draftBlur, setDraftBlur] = useState(persisted.blurStrength);
  const [inputId, setInputId] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const memberIds = useMemo(() => {
    const ids = new Set<string>();
    for (const rule of persisted.groupRules) {
      for (const m of rule.whitelist) ids.add(m.id);
      for (const m of rule.blacklist) ids.add(m.id);
    }
    return [...ids];
  }, [persisted.groupRules]);

  const groupIdsKey = persisted.groupRules.map((rule) => rule.id).join(',');
  const memberIdsKey = memberIds.join(',');

  const catalogQuery = useQuery({
    queryKey: ['ext', ctx.id, 'contact-names', groupIdsKey, memberIdsKey],
    queryFn: () =>
      loadContactNameCatalog(ctx, {
        unresolvedUserIds: memberIds,
        preferredGroupIds: persisted.groupRules.map((rule) => rule.id),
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

  // Backfill resolved group and member nicknames so they remain readable offline.
  useEffect(() => {
    if (!groupNames || !userNames) return;
    let changed = false;
    const nextRules = persisted.groupRules.map((rule) => {
      let ruleChanged = false;
      const liveGroup = groupNames.get(rule.id);
      const nextName = liveGroup && liveGroup !== rule.name ? liveGroup : rule.name;
      if (nextName !== rule.name) ruleChanged = true;

      const updateMembers = (list: GroupNsfwRule['whitelist']) =>
        list.map((member) => {
          const live = userNames.get(member.id);
          if (live && live !== member.name) {
            ruleChanged = true;
            return { ...member, name: live };
          }
          return member;
        });

      const nextWhitelist = updateMembers(rule.whitelist);
      const nextBlacklist = updateMembers(rule.blacklist);
      if (ruleChanged) {
        changed = true;
        return { ...rule, name: nextName, whitelist: nextWhitelist, blacklist: nextBlacklist };
      }
      return rule;
    });

    if (changed) {
      void updateConfig({ groupRules: nextRules }).catch(() => {});
    }
  }, [groupNames, userNames, persisted.groupRules, updateConfig]);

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

  const handleAddGroup = async () => {
    const trimmed = inputId.trim();
    if (!trimmed || adding) return;
    if (!/^\d{5,15}$/.test(trimmed)) {
      setInputError('请输入正确的 QQ 群号');
      return;
    }
    setInputError(undefined);
    setAdding(true);
    try {
      const resolvedName = groupNames?.get(trimmed) ?? (await resolveGroupName(ctx, Number(trimmed)));
      const { nextRules } = addGroupRule(persisted.groupRules, { id: trimmed, name: resolvedName });
      persistPatch({ groupRules: nextRules });
      setInputId('');
    } finally {
      setAdding(false);
    }
  };

  const handleToggleRule = (rule: GroupNsfwRule) => {
    const { nextRules } = toggleGroupEnabled(persisted.groupRules, { id: rule.id, name: rule.name });
    persistPatch({ groupRules: nextRules });
  };

  const handleRemoveRule = (groupId: string) => {
    persistPatch({ groupRules: removeGroupRule(persisted.groupRules, groupId) });
  };

  const handleRemoveMember = (groupId: string, mode: GroupFilterMode, memberId: string) => {
    persistPatch({ groupRules: removeGroupMember(persisted.groupRules, groupId, mode, memberId) });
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

      {/* Managed groups & per-group whitelist/blacklist members */}
      <div className="mp-manage">
        <div className="mp-manage-header">
          <span className="mp-manage-title">群聊防护 ({persisted.groupRules.length})</span>
        </div>

        <div className="mp-add-row">
          <TextField
            value={inputId}
            onChange={(value) => {
              setInputId(value);
              if (inputError) setInputError(undefined);
            }}
            placeholder="输入群号添加…"
            isInvalid={Boolean(inputError)}
            errorMessage={inputError}
            monospace
            className="mp-add-input"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleAddGroup();
              }
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            isDisabled={!inputId.trim()}
            isPending={adding}
            onPress={() => void handleAddGroup()}
          >
            添加
          </Button>
        </div>

        {persisted.groupRules.length === 0 ? (
          <p className="mp-empty">
            暂未配置任何群聊，可在群聊右上角点击图标开启，或右键该图标管理群成员白名单/黑名单
          </p>
        ) : (
          <ul className="mp-target-list">
            {persisted.groupRules.map((rule) => {
              const displayName = groupNames?.get(rule.id) || rule.name;
              const active = isGroupRuleActive(rule);
              const activeMembers = rule.mode === 'blacklist' ? rule.blacklist : rule.whitelist;
              return (
                <li key={rule.id} className="mp-group-card">
                  <div className="mp-group-card-top">
                    <div className="mp-group-head">
                      <Avatar
                        src={groupAvatarUrl(rule.id)}
                        name={displayName || rule.id}
                        size="sm"
                        className="mp-group-avatar"
                      />
                      <div className="mp-target-meta">
                        <span className="mp-target-name">{displayName || rule.id}</span>
                        <span className="mp-target-sub">
                          {displayName && <span className="mp-target-id">{rule.id}</span>}
                          <span>{ruleModeSummary(rule)}</span>
                        </span>
                      </div>
                    </div>
                    <div className="mp-group-card-actions">
                      <Switch
                        size="sm"
                        isSelected={active}
                        onChange={() => handleToggleRule(rule)}
                        aria-label={`切换 ${displayName || rule.id} NSFW 防护`}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => handleRemoveRule(rule.id)}
                        aria-label={`移除 ${displayName || rule.id}`}
                      >
                        移除
                      </Button>
                    </div>
                  </div>

                  {activeMembers.length > 0 && (
                    <div className="mp-member-chips">
                      {activeMembers.map((member) => {
                        const memberLabel = userNames?.get(member.id) || member.name || member.id;
                        const avatarSrc = userAvatarUrl(member.id);
                        return (
                          <span key={member.id} className="mp-member-chip">
                            {avatarSrc && (
                              <img
                                src={avatarSrc}
                                alt=""
                                loading="lazy"
                                className="mp-member-chip-avatar"
                              />
                            )}
                            <span className="mp-member-chip-name">{memberLabel}</span>
                            <button
                              type="button"
                              className="mp-member-chip-rm"
                              aria-label={`移除 ${memberLabel}`}
                              onClick={() => handleRemoveMember(rule.id, rule.mode, member.id)}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Stack>
  );
}
