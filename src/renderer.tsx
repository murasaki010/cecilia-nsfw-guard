import type { Friend, GroupMember } from '@acidify/cecilia-plugin-sdk/model';
import { defineRendererPlugin, type RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Tooltip, toast } from '@acidify/cecilia-plugin-sdk/ui';

import {
  formatShortLabel,
  hasTarget,
  isSupportedMediaSegment,
  readMediaPrivacyConfig,
  resolveGroupId,
  resolveSenderId,
  toggleTarget,
} from './config.ts';
import { friendDisplayName, memberDisplayName, resolveGroupName, resolveUserName } from './contacts.ts';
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
  const enabled = hasTarget(config.enabledGroups, groupId);
  const label = enabled ? '关闭当前群 NSFW 防护' : '开启当前群 NSFW 防护';

  const handleToggle = () => {
    void (async () => {
      try {
        const resolvedName = enabled ? groupName : await resolveGroupName(ctx, Number(groupId), groupName);
        const { nextList, enabled: nextEnabled } = toggleTarget(config.enabledGroups, {
          id: groupId,
          name: resolvedName,
        });
        await ctx.config.update({ enabledGroups: nextList });
        toast(nextEnabled ? '已为当前群开启 NSFW 防护' : '已关闭当前群 NSFW 防护');
      } catch {
        toast.danger('切换 NSFW 防护失败');
      }
    })();
  };

  return (
    <Tooltip content={label} placement="bottom">
      <Button
        isIconOnly
        size="sm"
        variant={enabled ? 'danger-soft' : 'ghost'}
        aria-pressed={enabled}
        aria-label={label}
        onPress={handleToggle}
        className={`mp-header-btn ${enabled ? 'is-nsfw' : ''}`}
      >
        {enabled ? <ShieldAlertIcon className="mp-header-icon" /> : <ShieldIcon className="mp-header-icon" />}
      </Button>
    </Tooltip>
  );
}

export default defineRendererPlugin({
  activate(ctx) {
    // Lightweight in-memory nickname cache so synchronous context menu labels show nicknames right away.
    const cachedUserNames = new Map<string, string>();
    let disposed = false;

    const warmFriends = () => {
      void ctx.contacts
        .listFriends()
        .then((friends: Friend[]) => {
          if (disposed) return;
          for (const friend of friends) {
            const label = friendDisplayName(friend);
            if (label) cachedUserNames.set(String(friend.uin), label);
          }
        })
        .catch(() => {});
    };

    const warmGroupMembers = (groupUin: number) => {
      void ctx.contacts
        .getGroupMembers(groupUin)
        .then((members: GroupMember[]) => {
          if (disposed) return;
          for (const member of members) {
            const label = memberDisplayName(member);
            if (label) cachedUserNames.set(String(member.uin), label);
          }
        })
        .catch(() => {});
    };

    warmFriends();
    const initialChat = ctx.workspace.getActiveChat();
    if (initialChat?.peer.scene === 'group') warmGroupMembers(initialChat.peer.uin);

    ctx.workspace.onActiveChatChange((chat) => {
      if (chat?.peer.scene === 'group') warmGroupMembers(chat.peer.uin);
    });

    ctx.events.on('account:changed', (account) => {
      cachedUserNames.clear();
      if (account.online) {
        warmFriends();
        const active = ctx.workspace.getActiveChat();
        if (active?.peer.scene === 'group') warmGroupMembers(active.peer.uin);
      }
    });

    ctx.subscriptions.add(() => {
      disposed = true;
      cachedUserNames.clear();
    });

    ctx.messages.registerStandaloneRenderer({
      id: 'media-privacy-standalone',
      segmentType: '*',
      priority: 100,
      match: (segment) => isSupportedMediaSegment(segment),
      render: ({ message, fileContext, renderDefault }) => {
        const activePeer = ctx.workspace.getActiveChat()?.peer;
        return (
          <MediaPrivacyBox
            ctx={ctx}
            groupId={resolveGroupId(message, fileContext, undefined, activePeer)}
            senderId={resolveSenderId(message, fileContext, undefined, activePeer)}
            renderDefault={renderDefault}
          />
        );
      },
    });

    ctx.messages.registerSegmentRenderer({
      id: 'media-privacy-inline',
      segmentType: '*',
      priority: 100,
      match: (segment) => isSupportedMediaSegment(segment),
      render: ({ message, fileContext, peer, renderDefault }) => {
        const activePeer = ctx.workspace.getActiveChat()?.peer;
        return (
          <MediaPrivacyBox
            ctx={ctx}
            groupId={resolveGroupId(message, fileContext, peer, activePeer)}
            senderId={resolveSenderId(message, fileContext, peer, activePeer)}
            inline
            renderDefault={renderDefault}
          />
        );
      },
    });

    ctx.settings.registerPanel(({ config, updateConfig }) => (
      <SettingsPanel ctx={ctx} config={config} updateConfig={updateConfig} />
    ));

    // Group chat header icon toggle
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

    // Right-click a message/image to toggle NSFW mode for its sender
    ctx.menus.register('menu.message', {
      id: 'toggle-sender-nsfw',
      group: 'nsfw-privacy',
      priority: 30,
      when: ({ message }) => Boolean(message && !message.outgoing && message.sender?.uin),
      label: ({ message }) => {
        if (!message?.sender?.uin) return '开启 NSFW 模式';
        const config = readMediaPrivacyConfig(ctx.config.get());
        const id = String(message.sender.uin);
        const savedName = config.enabledUsers.find((entry) => entry.id === id)?.name;
        const bestName = message.sender.name?.trim() || cachedUserNames.get(id) || savedName;
        const name = formatShortLabel(bestName, id);
        return hasTarget(config.enabledUsers, id)
          ? `对「${name}」关闭 NSFW 模式`
          : `对「${name}」开启 NSFW 模式`;
      },
      icon: ({ message }) => {
        const config = readMediaPrivacyConfig(ctx.config.get());
        const id = message?.sender?.uin ? String(message.sender.uin) : undefined;
        return hasTarget(config.enabledUsers, id) ? (
          <ShieldAlertIcon className="mp-menu-icon" />
        ) : (
          <ShieldIcon className="mp-menu-icon" />
        );
      },
      onAction: async ({ message }) => {
        if (!message?.sender?.uin) return;
        const uin = message.sender.uin;
        const id = String(uin);
        const config = readMediaPrivacyConfig(ctx.config.get());
        const groupUin = message.peer.scene === 'group' ? message.peer.uin : undefined;
        const name = await resolveUserName(ctx, uin, {
          ...(groupUin !== undefined ? { groupUin } : {}),
          fallbackName: message.sender.name || cachedUserNames.get(id),
        });
        if (name) cachedUserNames.set(id, name);
        const { nextList, enabled } = toggleTarget(config.enabledUsers, { id, name });
        try {
          await ctx.config.update({ enabledUsers: nextList });
          const display = formatShortLabel(name, id);
          toast(enabled ? `已对「${display}」开启 NSFW 模式` : `已对「${display}」关闭 NSFW 模式`);
        } catch {
          toast.danger('切换 NSFW 模式失败');
        }
      },
    });

    // Right-click a friend or group conversation in the sidebar
    ctx.menus.register('menu.conversation', {
      id: 'toggle-conversation-nsfw',
      group: 'nsfw-privacy',
      priority: 30,
      when: ({ conversation }) => conversation.peer.scene === 'friend' || conversation.peer.scene === 'group',
      label: ({ conversation }) => {
        const config = readMediaPrivacyConfig(ctx.config.get());
        const id = String(conversation.peer.uin);
        if (conversation.peer.scene === 'group') {
          return hasTarget(config.enabledGroups, id) ? '对本群关闭 NSFW 模式' : '对本群开启 NSFW 模式';
        }
        return hasTarget(config.enabledUsers, id) ? '对其关闭 NSFW 模式' : '对其开启 NSFW 模式';
      },
      icon: ({ conversation }) => {
        const config = readMediaPrivacyConfig(ctx.config.get());
        const id = String(conversation.peer.uin);
        const active =
          conversation.peer.scene === 'group'
            ? hasTarget(config.enabledGroups, id)
            : hasTarget(config.enabledUsers, id);
        return active ? <ShieldAlertIcon className="mp-menu-icon" /> : <ShieldIcon className="mp-menu-icon" />;
      },
      onAction: async ({ conversation }) => {
        const uin = conversation.peer.uin;
        const id = String(uin);
        const config = readMediaPrivacyConfig(ctx.config.get());
        try {
          if (conversation.peer.scene === 'group') {
            const name = await resolveGroupName(ctx, uin, conversation.name);
            const { nextList, enabled } = toggleTarget(config.enabledGroups, { id, name });
            await ctx.config.update({ enabledGroups: nextList });
            toast(enabled ? '已为该群开启 NSFW 模式' : '已关闭该群 NSFW 模式');
          } else {
            const name = await resolveUserName(ctx, uin, { fallbackName: conversation.name });
            if (name) cachedUserNames.set(id, name);
            const { nextList, enabled } = toggleTarget(config.enabledUsers, { id, name });
            await ctx.config.update({ enabledUsers: nextList });
            toast(enabled ? '已对其开启 NSFW 模式' : '已对其关闭 NSFW 模式');
          }
        } catch {
          toast.danger('切换 NSFW 模式失败');
        }
      },
    });

    // Keyboard shortcut to toggle NSFW for the active conversation
    ctx.commands.register({
      id: 'media-privacy.toggle-active-nsfw',
      title: '切换当前会话 NSFW 防护',
      category: 'NSFW 防护',
      description: '为当前打开的群聊或好友开启/关闭 NSFW 防护',
      defaultShortcut: 'Mod+Shift+N',
      when: () => {
        const scene = ctx.workspace.getActiveChat()?.peer.scene;
        return scene === 'group' || scene === 'friend';
      },
      run: async () => {
        const active = ctx.workspace.getActiveChat();
        if (!active) return;
        const uin = active.peer.uin;
        const id = String(uin);
        const current = readMediaPrivacyConfig(ctx.config.get());
        if (active.peer.scene === 'group') {
          const name = await resolveGroupName(ctx, uin, active.conversation.name);
          const { nextList, enabled } = toggleTarget(current.enabledGroups, { id, name });
          await ctx.config.update({ enabledGroups: nextList });
          toast(enabled ? '已为当前群开启 NSFW 防护' : '已关闭当前群 NSFW 防护');
        } else if (active.peer.scene === 'friend') {
          const name = await resolveUserName(ctx, uin, { fallbackName: active.conversation.name });
          if (name) cachedUserNames.set(id, name);
          const { nextList, enabled } = toggleTarget(current.enabledUsers, { id, name });
          await ctx.config.update({ enabledUsers: nextList });
          toast(enabled ? '已对当前好友开启 NSFW 防护' : '已关闭当前好友 NSFW 防护');
        }
      },
    });
  },
});
