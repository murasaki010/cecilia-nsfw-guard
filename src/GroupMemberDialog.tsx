import type { GroupMember } from '@acidify/cecilia-plugin-sdk/model';
import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Checkbox, Dialog, Spinner, Stack, TextField } from '@acidify/cecilia-plugin-sdk/ui';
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
import { memberDisplayName } from './contacts.ts';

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
  const config = readMediaPrivacyConfig(ctx.config.useConfig());
  const rule = findGroupRule(config.groupRules, groupId);
  const [selectedMode, setSelectedMode] = useState<GroupFilterMode>(rule?.mode ?? 'blacklist');
  const [query, setQuery] = useState('');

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

    // Seed with saved targets first so offline or departed members can still be unchecked.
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
    const nextRules = setGroupMode(config.groupRules, { id: groupId, name: groupName }, mode);
    void ctx.config.update({ groupRules: nextRules }).catch(() => {});
  };

  const handleToggleMember = (member: { id: string; name: string }) => {
    const nextRules = toggleGroupMember(
      config.groupRules,
      { id: groupId, name: groupName },
      effectiveMode,
      member,
    );
    void ctx.config.update({ groupRules: nextRules }).catch(() => {});
  };

  const handleClear = () => {
    const nextRules = clearGroupModeMembers(config.groupRules, groupId, effectiveMode);
    void ctx.config.update({ groupRules: nextRules }).catch(() => {});
  };

  const trimmedQuery = query.trim();
  const canAddManualUin = /^\d{5,15}$/.test(trimmedQuery) && !rows.some((row) => row.id === trimmedQuery);

  const modeHint =
    effectiveMode === 'whitelist'
      ? '白名单模式：全群默认模糊，勾选的成员不模糊'
      : '黑名单模式：仅对勾选的成员应用模糊';

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={`${groupName || groupId} · 群成员 NSFW 设置`}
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
        <div className="mp-mode-switch" role="tablist" aria-label="群成员过滤模式">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'whitelist'}
            className={`mp-mode-btn ${effectiveMode === 'whitelist' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('whitelist')}
          >
            白名单（豁免）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'blacklist'}
            className={`mp-mode-btn ${effectiveMode === 'blacklist' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('blacklist')}
          >
            黑名单（仅模糊）
          </button>
        </div>

        <p className="mp-mode-hint">{modeHint}</p>

        <TextField
          value={query}
          onChange={setQuery}
          placeholder="搜索群成员昵称或 QQ 号…"
          className="mp-member-search"
        />

        {canAddManualUin && (
          <div className="mp-manual-add">
            <span className="mp-manual-add-text">未在当前列表找到 {trimmedQuery}</span>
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
            <ul className="mp-member-list">
              {rows.map((item) => (
                <li key={item.id} className={`mp-member-row ${item.checked ? 'is-checked' : ''}`}>
                  <Checkbox
                    isSelected={item.checked}
                    onChange={() => handleToggleMember({ id: item.id, name: item.name })}
                    label={
                      <span className="mp-member-label">
                        <span className="mp-member-name">
                          {item.name || item.id}
                          {item.isSelf ? '（我）' : ''}
                        </span>
                        {item.name && <span className="mp-member-id">{item.id}</span>}
                      </span>
                    }
                    className="mp-member-checkbox"
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </Stack>
    </Dialog>
  );
}
