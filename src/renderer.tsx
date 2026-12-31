import { defineRendererPlugin, type RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Tooltip } from '@acidify/cecilia-plugin-sdk/ui';
import type { MouseEvent } from 'react';

import {
  findGroupRule,
  isGroupRuleActive,
  isSupportedMediaSegment,
  readMediaPrivacyConfig,
  resolveGroupId,
  resolveSenderId,
  toggleGroupEnabled,
} from './config.ts';
import { resolveGroupName } from './contacts.ts';
import { GroupMemberDialog } from './GroupMemberDialog.tsx';
import { ShieldAlertIcon, ShieldIcon } from './icons.tsx';
import { MediaPrivacyBox } from './MediaPrivacyBox.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';
import './styles.css';

function GroupNsfwToggle({
  ctx,
  groupId,
  groupName,
}: {
  ctx: RendererExtensionContext;
  groupId: string;
  groupName: string;
}) {
  const config = readMediaPrivacyConfig(ctx.config.useConfig());
  const rule = findGroupRule(config.groupRules, groupId);
  const active = isGroupRuleActive(rule);

  const statusDetail = !active
    ? 'NSFW 开启（右键管理成员）'
    : rule?.mode === 'blacklist'
      ? `NSFW 关闭 · 黑名单 ${rule.blacklist.length} 人（右键管理）`
      : rule && rule.whitelist.length > 0
        ? `NSFW 关闭 · 白名单 ${rule.whitelist.length} 人（右键管理）`
        : 'NSFW 关闭（右键管理成员）';

  const handleToggle = () => {
    void (async () => {
      try {
        const resolvedName = active ? groupName : await resolveGroupName(ctx, Number(groupId), groupName);
        const { nextRules } = toggleGroupEnabled(config.groupRules, {
          id: groupId,
          name: resolvedName,
        });
        await ctx.config.update({ groupRules: nextRules });
      } catch {
        // Ignore persistence errors silently.
      }
    })();
  };

  const handleContextMenu = (event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    ctx.overlays.open(`group-members:${groupId}`, ({ close }) => (
      <GroupMemberDialog ctx={ctx} groupId={groupId} groupName={groupName} onClose={close} />
    ));
  };

  return (
    <Tooltip content={statusDetail} placement="bottom">
      <span className="mp-header-trigger" onContextMenu={handleContextMenu}>
        <Button
          isIconOnly
          size="sm"
          variant={active ? 'danger-soft' : 'ghost'}
          aria-pressed={active}
          aria-label={active ? 'NSFW 关闭' : 'NSFW 开启'}
          onPress={handleToggle}
          className={`mp-header-btn ${active ? 'is-nsfw' : ''}`}
        >
          {active ? <ShieldAlertIcon className="mp-header-icon" /> : <ShieldIcon className="mp-header-icon" />}
        </Button>
      </span>
    </Tooltip>
  );
}

export default defineRendererPlugin({
  activate(ctx) {
    ctx.messages.registerStandaloneRenderer({
      id: 'nsfw-guard-standalone',
      segmentType: '*',
      priority: 100,
      match: (segment) => isSupportedMediaSegment(segment),
      render: ({ message, fileContext, renderDefault }) => {
        const activePeer = ctx.workspace.getActiveChat()?.peer;
        return (
          <MediaPrivacyBox
            ctx={ctx}
            groupId={resolveGroupId(message, fileContext, undefined, activePeer)}
            senderId={resolveSenderId(message)}
            renderDefault={renderDefault}
          />
        );
      },
    });

    ctx.messages.registerSegmentRenderer({
      id: 'nsfw-guard-inline',
      segmentType: '*',
      priority: 100,
      match: (segment) => isSupportedMediaSegment(segment),
      render: ({ message, fileContext, peer, renderDefault }) => {
        const activePeer = ctx.workspace.getActiveChat()?.peer;
        return (
          <MediaPrivacyBox
            ctx={ctx}
            groupId={resolveGroupId(message, fileContext, peer, activePeer)}
            senderId={resolveSenderId(message)}
            inline
            renderDefault={renderDefault}
          />
        );
      },
    });

    ctx.settings.registerPanel(({ config, updateConfig }) => (
      <SettingsPanel ctx={ctx} config={config} updateConfig={updateConfig} />
    ));

    // Group chat header shield icon: left-click toggles NSFW, right-click opens whitelist/blacklist member dialog.
    ctx.slots.register('chat.header.actions', {
      id: 'group-nsfw-toggle',
      priority: 40,
      when: ({ conversation }) => conversation.peer.scene === 'group',
      render: ({ conversation }) => (
        <GroupNsfwToggle
          ctx={ctx}
          groupId={String(conversation.peer.uin)}
          groupName={conversation.name}
        />
      ),
    });

    // Right-click a group conversation in the sidebar
    ctx.menus.register('menu.conversation', {
      id: 'toggle-group-nsfw',
      group: 'nsfw-privacy',
      priority: 30,
      when: ({ conversation }) => conversation.peer.scene === 'group',
      label: ({ conversation }) => {
        const config = readMediaPrivacyConfig(ctx.config.get());
        const rule = findGroupRule(config.groupRules, String(conversation.peer.uin));
        return isGroupRuleActive(rule) ? 'NSFW 关闭' : 'NSFW 开启';
      },
      icon: ({ conversation }) => {
        const config = readMediaPrivacyConfig(ctx.config.get());
        const rule = findGroupRule(config.groupRules, String(conversation.peer.uin));
        return isGroupRuleActive(rule) ? (
          <ShieldAlertIcon className="mp-menu-icon" />
        ) : (
          <ShieldIcon className="mp-menu-icon" />
        );
      },
      onAction: async ({ conversation }) => {
        const uin = conversation.peer.uin;
        const id = String(uin);
        const config = readMediaPrivacyConfig(ctx.config.get());
        try {
          const name = await resolveGroupName(ctx, uin, conversation.name);
          const { nextRules } = toggleGroupEnabled(config.groupRules, { id, name });
          await ctx.config.update({ groupRules: nextRules });
        } catch {
          // Ignore persistence errors silently.
        }
      },
    });

    // Keyboard shortcut to toggle NSFW for the active group chat
    ctx.commands.register({
      id: 'nsfw-guard.toggle-active-nsfw',
      title: '切换当前群 NSFW 防护',
      category: 'NSFW 防护',
      description: '为当前打开的群聊开启或关闭 NSFW 防护',
      defaultShortcut: 'Mod+Shift+N',
      when: () => ctx.workspace.getActiveChat()?.peer.scene === 'group',
      run: async () => {
        const active = ctx.workspace.getActiveChat();
        if (!active || active.peer.scene !== 'group') return;
        const uin = active.peer.uin;
        const id = String(uin);
        const current = readMediaPrivacyConfig(ctx.config.get());
        try {
          const name = await resolveGroupName(ctx, uin, active.conversation.name);
          const { nextRules } = toggleGroupEnabled(current.groupRules, { id, name });
          await ctx.config.update({ groupRules: nextRules });
        } catch {
          // Ignore persistence errors silently.
        }
      },
    });
  },
});
