import type { GroupMember } from '@acidify/cecilia-plugin-sdk/model';
import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Avatar, Button, Dialog, Spinner, Stack, TextField } from '@acidify/cecilia-plugin-sdk/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import {
  clearGroupModeMembers,
  findGroupRule,
  type GroupFilterMode,
  hasTarget,
  type ManagedTarget,
  readMediaPrivacyConfig,
  setGroupMode,
  toggleGroupMember,
} from './config.ts';
import { updatePrivacyConfig } from './config-queue.ts';
import { memberDisplayName, userAvatarUrl } from './contacts.ts';

const INITIAL_VISIBLE_MEMBERS = 100;
const VISIBLE_MEMBERS_STEP = 100;

export interface GroupMemberDialogProps {
  ctx: RendererExtensionContext;
  groupId: string;
  groupName: string;
  onClose: () => void;
}

interface MemberRowItem {
  id: string;
  name: string;
  checked: boolean;
  isSelf: boolean;
}

export function GroupMemberDialog({ ctx, groupId, groupName, onClose }: GroupMemberDialogProps) {
  const rawConfig = ctx.config.useConfig();
  const config = useMemo(() => readMediaPrivacyConfig(rawConfig), [rawConfig]);
  const rule = findGroupRule(config.groupRules, groupId);
  const [selectedMode, setSelectedMode] = useState<GroupFilterMode>(rule?.mode ?? 'blacklist');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_MEMBERS);

  const effectiveMode: GroupFilterMode = rule ? rule.mode : selectedMode;
  const activeMembers: readonly ManagedTarget[] =
    effectiveMode === 'whitelist' ? (rule?.whitelist ?? []) : (rule?.blacklist ?? []);

  const groupUin = Number(groupId);
  const selfUin = ctx.account.getSelf()?.uin;

  const membersQuery = useQuery({
    queryKey: ['ext', ctx.id, 'group-members', groupId],
    queryFn: () => ctx.contacts.getGroupMembers(groupUin).catch(() => [] as GroupMember[]),
    staleTime: 60_000,
  });

  const rows = useMemo<MemberRowItem[]>(() => {
    const byId = new Map<string, MemberRowItem>();

    for (const saved of activeMembers) {
      byId.set(saved.id, {
        id: saved.id,
        name: saved.name,
        checked: true,
        isSelf: selfUin !== undefined && String(selfUin) === saved.id,
      });
    }

    for (const member of membersQuery.data ?? []) {
      const id = String(member.uin);
      const liveName = memberDisplayName(member);
      const prev = byId.get(id);
      byId.set(id, {
        id,
        name: liveName || prev?.name || '',
        checked: hasTarget(activeMembers, id),
        isSelf: selfUin !== undefined && member.uin === selfUin,
      });
    }

    const needle = query.trim().toLowerCase();
    const list = [...byId.values()].filter((item) => {
      if (!needle) return true;
      return item.id.includes(needle) || item.name.toLowerCase().includes(needle);
    });

    list.sort((a, b) => {
      if (a.checked !== b.checked) return a.checked ? -1 : 1;
      const labelA = a.name || a.id;
      const labelB = b.name || b.id;
      return labelA.localeCompare(labelB, 'zh-CN');
    });

    return list;
  }, [activeMembers, membersQuery.data, query, selfUin]);

  const handleModeChange = (mode: GroupFilterMode) => {
    setSelectedMode(mode);
    void updatePrivacyConfig(ctx, (latest) => ({
      groupRules: setGroupMode(latest.groupRules, { id: groupId, name: groupName }, mode),
    }));
  };

  const handleToggleMember = (member: { id: string; name: string }) => {
    void updatePrivacyConfig(ctx, (latest) => ({
      groupRules: toggleGroupMember(latest.groupRules, { id: groupId, name: groupName }, effectiveMode, member),
    }));
  };

  const handleClear = () => {
    void updatePrivacyConfig(ctx, (latest) => ({
      groupRules: clearGroupModeMembers(latest.groupRules, groupId, effectiveMode),
    }));
  };

  const trimmedQuery = query.trim();
  const canAddManualUin = /^\d{5,15}$/.test(trimmedQuery) && !rows.some((row) => row.id === trimmedQuery);
  const visibleRows = rows.length > visibleLimit ? rows.slice(0, visibleLimit) : rows;
  const remainingCount = rows.length - visibleRows.length;

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="NSFW 设置"
      footer={
        <div className="mp-dialog-footer">
          <div className="mp-dialog-footer-left">
            <span className="mp-dialog-count">已选 {activeMembers.length} 人</span>
            {activeMembers.length > 0 && (
              <Button variant="ghost" size="sm" onPress={handleClear}>
                清空
              </Button>
            )}
          </div>
          <Button variant="primary" size="sm" onPress={onClose}>
            完成
          </Button>
        </div>
      }
    >
      <Stack gap="sm" className="mp-member-dialog">
        <div className="mp-mode-switch" role="tablist" aria-label="过滤模式">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'whitelist'}
            className={`mp-mode-btn ${effectiveMode === 'whitelist' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('whitelist')}
          >
            白名单
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'blacklist'}
            className={`mp-mode-btn ${effectiveMode === 'blacklist' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('blacklist')}
          >
            黑名单
          </button>
        </div>

        <TextField
          value={query}
          onChange={(value) => {
            setQuery(value);
            setVisibleLimit(INITIAL_VISIBLE_MEMBERS);
          }}
          placeholder="搜索群成员昵称或 QQ 号…"
          className="mp-member-search"
        />

        {canAddManualUin && (
          <div className="mp-manual-add">
            <span className="mp-manual-add-text">{trimmedQuery}</span>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => {
                handleToggleMember({ id: trimmedQuery, name: '' });
                setQuery('');
              }}
            >
              加入名单
            </Button>
          </div>
        )}

        <div className="mp-member-list-wrap">
          {membersQuery.isPending && rows.length === 0 ? (
            <div className="mp-member-loading">
              <Spinner size="sm" />
            </div>
          ) : rows.length === 0 ? (
            <p className="mp-empty">未找到匹配的群成员</p>
          ) : (
            <>
              <ul className="mp-member-list">
                {visibleRows.map((item) => {
                  const displayName = item.name || item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={item.checked}
                        className={`mp-member-row ${item.checked ? 'is-checked' : ''}`}
                        onClick={() => handleToggleMember({ id: item.id, name: item.name })}
                      >
                        <Avatar
                          src={userAvatarUrl(item.id)}
                          name={displayName}
                          size="sm"
                          className="mp-member-avatar"
                        />
                        <span className="mp-member-label">
                          <span className="mp-member-name">
                            {displayName}
                            {item.isSelf ? '（我）' : ''}
                          </span>
                          {item.name && <span className="mp-member-id">{item.id}</span>}
                        </span>
                        <span className={`mp-check ${item.checked ? 'is-checked' : ''}`} aria-hidden="true">
                          {item.checked && (
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2.4}>
                              <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {remainingCount > 0 && (
                <div className="mp-member-more">
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => setVisibleLimit((prev) => prev + VISIBLE_MEMBERS_STEP)}
                  >
                    显示更多（剩余 {remainingCount} 人）
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </Stack>
    </Dialog>
  );
}
