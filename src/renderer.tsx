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
import { resolveGroupName, resolveUserName } from './contacts.ts';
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
  const label = enabled ? 'NSFW 关闭' : 'NSFW 开启';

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

function ProfileNsfwButton({
  ctx,
  uin,
  name,
  groupUin,
}: {
  ctx: RendererExtensionContext;
  uin: number;
  name: string;
  groupUin?: number;
}) {
  const config = readMediaPrivacyConfig(ctx.config.useConfig());
  const id = String(uin);
  const enabled = hasTarget(config.enabledUsers, id);
  const label = enabled ? 'NSFW 关闭' : 'NSFW 开启';

  const handleToggle = () => {
    void (async () => {
      try {
        const resolvedName = enabled
          ? name
          : await resolveUserName(ctx, uin, {
              ...(groupUin !== undefined ? { groupUin } : {}),
              fallbackName: name,
            });
        const { nextList, enabled: nextEnabled } = toggleTarget(config.enabledUsers, {
          id,
          name: resolvedName,
        });
        await ctx.config.update({ enabledUsers: nextList });
        const display = formatShortLabel(resolvedName, id);
        toast(nextEnabled ? `已对「${display}」开启 NSFW 防护` : `已对「${display}」关闭 NSFW 防护`);
      } catch {
        toast.danger('切换 NSFW 防护失败');
      }
    })();
  };

  return (
    <div className="mp-profile-section">
      <button
        type="button"
        className={`mp-profile-action ${enabled ? 'is-nsfw' : ''}`}
        aria-pressed={enabled}
        onClick={handleToggle}
      >
        <span className="mp-profile-action-left">
          <span className="mp-profile-action-icon" aria-hidden="true">
            {enabled ? <ShieldAlertIcon className="mp-menu-icon" /> : <ShieldIcon className="mp-menu-icon" />}
          </span>
          <span className="mp-profile-action-label">{label}</span>
        </span>
      </button>
    </div>
  );
}

function ContactNsfwButton({
  ctx,
  uin,
  name,
}: {
  ctx: RendererExtensionContext;
  uin: number;
  name: string;
}) {
  const config = readMediaPrivacyConfig(ctx.config.useConfig());
  const id = String(uin);
  const enabled = hasTarget(config.enabledUsers, id);
  const label = enabled ? 'NSFW 关闭' : 'NSFW 开启';

  const handleToggle = () => {
    void (async () => {
      try {
        const resolvedName = enabled ? name : await resolveUserName(ctx, uin, { fallbackName: name });
        const { nextList, enabled: nextEnabled } = toggleTarget(config.enabledUsers, {
          id,
          name: resolvedName,
        });
        await ctx.config.update({ enabledUsers: nextList });
        const display = formatShortLabel(resolvedName, id);
        toast(nextEnabled ? `已对「${display}」开启 NSFW 防护` : `已对「${display}」关闭 NSFW 防护`);
      } catch {
        toast.danger('切换 NSFW 防护失败');
      }
    })();
  };

  return (
    <Button
      variant={enabled ? 'danger-soft' : 'secondary'}
      aria-pressed={enabled}
      onPress={handleToggle}
      className="mp-contact-btn"
    >
      {enabled ? <ShieldAlertIcon className="mp-menu-icon" /> : <ShieldIcon className="mp-menu-icon" />}
      <span>{label}</span>
    </Button>
  );
}

export default defineRendererPlugin({
  activate(ctx) {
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

    // Avatar profile card toggle (friend, group member, or user)
    ctx.slots.register('profile.card.sections', {
      id: 'profile-nsfw-toggle',
      priority: 60,
      when: ({ uin }) => {
        const selfUin = ctx.account.getSelf()?.uin;
        return uin > 0 && uin !== selfUin;
      },
      render: ({ uin, name, groupUin }) => (
        <ProfileNsfwButton
          ctx={ctx}
          uin={uin}
          name={name}
          {...(groupUin !== undefined ? { groupUin } : {})}
        />
      ),
    });

    // Friend detail page action button
    ctx.slots.register('contact.detail.actions', {
      id: 'contact-nsfw-toggle',
      priority: 60,
      when: ({ friend }) => friend.uin > 0 && friend.uin !== ctx.account.getSelf()?.uin,
      render: ({ friend, name }) => <ContactNsfwButton ctx={ctx} uin={friend.uin} name={name} />,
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
        const active =
          conversation.peer.scene === 'group'
            ? hasTarget(config.enabledGroups, id)
            : hasTarget(config.enabledUsers, id);
        return active ? 'NSFW 关闭' : 'NSFW 开启';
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
            toast(enabled ? '已为该群开启 NSFW 防护' : '已关闭该群 NSFW 防护');
          } else {
            const name = await resolveUserName(ctx, uin, { fallbackName: conversation.name });
            const { nextList, enabled } = toggleTarget(config.enabledUsers, { id, name });
            await ctx.config.update({ enabledUsers: nextList });
            const display = formatShortLabel(name, id);
            toast(enabled ? `已对「${display}」开启 NSFW 防护` : `已对「${display}」关闭 NSFW 防护`);
          }
        } catch {
          toast.danger('切换 NSFW 防护失败');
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
          const { nextList, enabled } = toggleTarget(current.enabledUsers, { id, name });
          await ctx.config.update({ enabledUsers: nextList });
          const display = formatShortLabel(name, id);
          toast(enabled ? `已对「${display}」开启 NSFW 防护` : `已对「${display}」关闭 NSFW 防护`);
        }
      },
    });
  },
});
