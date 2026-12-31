import type { Friend, Group, GroupMember } from '@acidify/cecilia-plugin-sdk/model';
import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';

export function groupDisplayName(group: Pick<Group, 'remark' | 'name'>): string {
  return group.remark.trim() || group.name.trim();
}

export function friendDisplayName(friend: Pick<Friend, 'remark' | 'nickname'>): string {
  return friend.remark.trim() || friend.nickname.trim();
}

export function memberDisplayName(member: Pick<GroupMember, 'card' | 'nickname'>): string {
  return member.card.trim() || member.nickname.trim();
}

export function userAvatarUrl(uin: string | number): string | undefined {
  const id = String(uin).trim();
  return /^[1-9]\d*$/.test(id) ? `/avatars/friend/${id}/100` : undefined;
}

export function groupAvatarUrl(groupUin: string | number): string | undefined {
  const id = String(groupUin).trim();
  return /^[1-9]\d*$/.test(id) ? `/avatars/group/${id}/100` : undefined;
}

export interface ContactNameCatalog {
  groups: ReadonlyMap<string, string>;
  users: ReadonlyMap<string, string>;
}

/**
 * Loads display names for groups, friends, and (when needed) members of specified or active groups.
 * Fails gracefully to empty maps while offline.
 */
export async function loadContactNameCatalog(
  ctx: RendererExtensionContext,
  options?: {
    unresolvedUserIds?: readonly string[];
    preferredGroupIds?: readonly string[];
  },
): Promise<ContactNameCatalog> {
  const groups = new Map<string, string>();
  const users = new Map<string, string>();

  const [groupList, friendList] = await Promise.all([
    ctx.contacts.listGroups().catch(() => [] as Group[]),
    ctx.contacts.listFriends().catch(() => [] as Friend[]),
  ]);

  for (const group of groupList) {
    const label = groupDisplayName(group);
    if (label) groups.set(String(group.uin), label);
  }

  const missingUsers = new Set((options?.unresolvedUserIds ?? []).filter(Boolean));
  if (missingUsers.size === 0) {
    return { groups, users };
  }

  // Prefer group member cards/nicknames from configured/active groups so names match the member dialog.
  const orderedGroupUins: number[] = [];
  const seenGroup = new Set<number>();
  const pushGroup = (raw: string | number | undefined) => {
    const uin = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isSafeInteger(uin) || uin <= 0 || seenGroup.has(uin)) return;
    seenGroup.add(uin);
    orderedGroupUins.push(uin);
  };

  for (const id of options?.preferredGroupIds ?? []) pushGroup(id);
  const activeChat = ctx.workspace.getActiveChat();
  if (activeChat?.peer.scene === 'group') pushGroup(activeChat.peer.uin);
  for (const group of groupList) pushGroup(group.uin);

  const maxGroupsToScan = 25;
  for (const groupUin of orderedGroupUins.slice(0, maxGroupsToScan)) {
    if (missingUsers.size === 0) break;
    const members = await ctx.contacts.getGroupMembers(groupUin).catch(() => [] as GroupMember[]);
    for (const member of members) {
      const id = String(member.uin);
      if (!missingUsers.has(id)) continue;
      const label = memberDisplayName(member);
      if (label) {
        users.set(id, label);
        missingUsers.delete(id);
      }
    }
  }

  // Fall back to friend remarks/nicknames for any remaining unresolved IDs.
  if (missingUsers.size > 0) {
    for (const friend of friendList) {
      const id = String(friend.uin);
      if (!missingUsers.has(id)) continue;
      const label = friendDisplayName(friend);
      if (label) {
        users.set(id, label);
        missingUsers.delete(id);
      }
    }
  }

  return { groups, users };
}

/** Resolves a single group's display name via contacts API, falling back to `fallbackName`. */
export async function resolveGroupName(
  ctx: RendererExtensionContext,
  groupUin: number,
  fallbackName?: string,
): Promise<string> {
  const trimmedFallback = fallbackName?.trim() ?? '';
  if (trimmedFallback) return trimmedFallback;
  const group = await ctx.contacts.getGroup(groupUin).catch(() => null);
  return group ? groupDisplayName(group) : '';
}

/** Resolves a single user's display name via friend list or group member list, falling back to `fallbackName`. */
export async function resolveUserName(
  ctx: RendererExtensionContext,
  userUin: number,
  options?: { groupUin?: number; fallbackName?: string },
): Promise<string> {
  const trimmedFallback = options?.fallbackName?.trim() ?? '';
  if (trimmedFallback) return trimmedFallback;

  const friend = await ctx.contacts.getFriend(userUin).catch(() => null);
  if (friend) {
    const label = friendDisplayName(friend);
    if (label) return label;
  }

  if (options?.groupUin) {
    const members = await ctx.contacts.getGroupMembers(options.groupUin).catch(() => [] as GroupMember[]);
    const matched = members.find((member) => member.uin === userUin);
    if (matched) {
      const label = memberDisplayName(matched);
      if (label) return label;
    }
  }

  return '';
}
