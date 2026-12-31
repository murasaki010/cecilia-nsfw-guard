import type { ChatMessage, Peer, Segment } from '@acidify/cecilia-plugin-sdk/model';
import type { ContentFileContext } from '@acidify/cecilia-plugin-sdk/renderer';

export interface ManagedTarget {
  id: string;
  name: string;
}

export type GroupFilterMode = 'whitelist' | 'blacklist';

export interface GroupNsfwRule {
  id: string;
  name: string;
  /** Whether NSFW protection is active for this group. */
  enabled: boolean;
  /**
   * - 'whitelist': blur all members in this group except those in `whitelist`.
   * - 'blacklist': blur only members in `blacklist` within this group.
   */
  mode: GroupFilterMode;
  whitelist: ManagedTarget[];
  blacklist: ManagedTarget[];
}

export interface MediaPrivacyConfig {
  /** Gaussian blur intensity percentage (1–100). */
  blurStrength: number;
  /** Per-group NSFW rules with whitelist / blacklist support. */
  groupRules: GroupNsfwRule[];
}

export const DEFAULT_BLUR_STRENGTH = 55;
export const MIN_BLUR_STRENGTH = 1;
export const MAX_BLUR_STRENGTH = 100;

export const defaultMediaPrivacyConfig: MediaPrivacyConfig = {
  blurStrength: DEFAULT_BLUR_STRENGTH,
  groupRules: [],
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function normalizeId(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(Math.trunc(raw));
  if (typeof raw === 'string') return raw.trim();
  return '';
}

function normalizeTargetList(raw: unknown): ManagedTarget[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: ManagedTarget[] = [];
  for (const item of raw) {
    let id = '';
    let name = '';
    if (typeof item === 'string' || typeof item === 'number') {
      id = normalizeId(item);
    } else if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      id = normalizeId(record.id);
      if (typeof record.name === 'string') name = record.name.trim();
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name });
  }
  return result;
}

function normalizeGroupRules(rawRules: unknown, legacyEnabledGroups: unknown): GroupNsfwRule[] {
  const map = new Map<string, GroupNsfwRule>();

  if (Array.isArray(rawRules)) {
    for (const item of rawRules) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const id = normalizeId(record.id);
      if (!id || map.has(id)) continue;
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      const enabled = typeof record.enabled === 'boolean' ? record.enabled : true;
      const mode: GroupFilterMode = record.mode === 'blacklist' ? 'blacklist' : 'whitelist';
      const whitelist = normalizeTargetList(record.whitelist);
      const blacklist = normalizeTargetList(record.blacklist);
      map.set(id, { id, name, enabled, mode, whitelist, blacklist });
    }
  } else if (Array.isArray(legacyEnabledGroups)) {
    // Migrate legacy `enabledGroups` from v1.0–v1.2 into whitelist-mode rules.
    for (const entry of normalizeTargetList(legacyEnabledGroups)) {
      if (map.has(entry.id)) continue;
      map.set(entry.id, {
        id: entry.id,
        name: entry.name,
        enabled: true,
        mode: 'whitelist',
        whitelist: [],
        blacklist: [],
      });
    }
  }

  return [...map.values()];
}

export function readMediaPrivacyConfig(raw: Record<string, unknown> | undefined): MediaPrivacyConfig {
  const source = raw ?? {};
  const rawBlur = source.blurStrength !== undefined ? source.blurStrength : source.mosaicStrength;
  return {
    blurStrength: clampInt(rawBlur, MIN_BLUR_STRENGTH, MAX_BLUR_STRENGTH, DEFAULT_BLUR_STRENGTH),
    groupRules: normalizeGroupRules(source.groupRules, source.enabledGroups),
  };
}

export function isSupportedMediaSegment(segment: Segment): boolean {
  return segment.type === 'image' || segment.type === 'market-face' || segment.type === 'video';
}

export function resolveGroupId(
  message?: Pick<ChatMessage, 'peer'>,
  fileContext?: Pick<ContentFileContext, 'peer'>,
  peerKey?: string,
  activePeer?: Peer,
): string | undefined {
  if (message?.peer) {
    return message.peer.scene === 'group' ? String(message.peer.uin) : undefined;
  }
  if (fileContext?.peer) {
    return fileContext.peer.scene === 'group' ? String(fileContext.peer.uin) : undefined;
  }
  if (typeof peerKey === 'string' && peerKey.length > 0) {
    return peerKey.startsWith('group:') ? peerKey.slice('group:'.length) : undefined;
  }
  if (activePeer?.scene === 'group') {
    return String(activePeer.uin);
  }
  return undefined;
}

export function resolveSenderId(message?: Pick<ChatMessage, 'sender'>): string | undefined {
  if (message?.sender?.uin) {
    return String(message.sender.uin);
  }
  return undefined;
}

export function hasTarget(list: readonly ManagedTarget[], id: string | undefined): boolean {
  return id !== undefined && list.some((entry) => entry.id === id);
}

export function findGroupRule(
  rules: readonly GroupNsfwRule[],
  groupId: string | undefined,
): GroupNsfwRule | undefined {
  if (!groupId) return undefined;
  return rules.find((rule) => rule.id === groupId);
}

/** Whether a group rule is currently blurring at least some messages in the group. */
export function isGroupRuleActive(rule: GroupNsfwRule | undefined): boolean {
  if (!rule || !rule.enabled) return false;
  return rule.mode === 'whitelist' || rule.blacklist.length > 0;
}

export function isMediaProtected(
  config: MediaPrivacyConfig,
  groupId: string | undefined,
  senderId: string | undefined,
): boolean {
  const rule = findGroupRule(config.groupRules, groupId);
  if (!rule || !rule.enabled) return false;
  if (rule.mode === 'whitelist') {
    return senderId === undefined || !hasTarget(rule.whitelist, senderId);
  }
  return senderId !== undefined && hasTarget(rule.blacklist, senderId);
}

function upsertRule(
  rules: readonly GroupNsfwRule[],
  groupId: string,
  groupName: string | undefined,
  updater: (existing: GroupNsfwRule | undefined) => GroupNsfwRule | null,
): GroupNsfwRule[] {
  const id = normalizeId(groupId);
  if (!id) return [...rules];
  const index = rules.findIndex((rule) => rule.id === id);
  const existing = index !== -1 ? rules[index] : undefined;
  const nextRule = updater(existing);
  if (nextRule === null) {
    return index === -1 ? [...rules] : rules.filter((rule) => rule.id !== id);
  }
  const resolvedName = groupName?.trim() || nextRule.name;
  const finalized: GroupNsfwRule = { ...nextRule, id, name: resolvedName };
  if (index === -1) return [...rules, finalized];
  const copy = [...rules];
  copy[index] = finalized;
  return copy;
}

/** Toggles group protection ON/OFF while preserving any configured whitelist/blacklist members. */
export function toggleGroupEnabled(
  rules: readonly GroupNsfwRule[],
  target: { id: string; name?: string },
): { nextRules: GroupNsfwRule[]; enabled: boolean } {
  const existing = findGroupRule(rules, target.id);
  const currentlyActive = isGroupRuleActive(existing);

  if (currentlyActive && existing) {
    // If no member lists are configured, remove the rule cleanly; otherwise keep lists and pause.
    const hasCustomMembers = existing.whitelist.length > 0 || existing.blacklist.length > 0;
    const nextRules = upsertRule(rules, target.id, target.name, () =>
      hasCustomMembers ? { ...existing, enabled: false } : null,
    );
    return { nextRules, enabled: false };
  }

  const nextRules = upsertRule(rules, target.id, target.name, (prev) => {
    if (!prev) {
      return {
        id: target.id,
        name: target.name?.trim() ?? '',
        enabled: true,
        mode: 'whitelist',
        whitelist: [],
        blacklist: [],
      };
    }
    // If re-enabling a blacklist rule that has no blacklisted members, switch to whitelist so left-click has immediate effect.
    const mode: GroupFilterMode = prev.mode === 'blacklist' && prev.blacklist.length === 0 ? 'whitelist' : prev.mode;
    return { ...prev, enabled: true, mode };
  });
  return { nextRules, enabled: true };
}

/** Sets a group's enabled state without deleting the rule (used by Settings toggle switch). */
export function setGroupEnabled(
  rules: readonly GroupNsfwRule[],
  groupId: string,
  enabled: boolean,
): GroupNsfwRule[] {
  const existing = findGroupRule(rules, groupId);
  if (!existing) return [...rules];
  if (!enabled) {
    return upsertRule(rules, groupId, existing.name, () => ({ ...existing, enabled: false }));
  }
  const mode: GroupFilterMode =
    existing.mode === 'blacklist' && existing.blacklist.length === 0 ? 'whitelist' : existing.mode;
  return upsertRule(rules, groupId, existing.name, () => ({ ...existing, enabled: true, mode }));
}

export function setGroupMode(
  rules: readonly GroupNsfwRule[],
  target: { id: string; name?: string },
  mode: GroupFilterMode,
): GroupNsfwRule[] {
  return upsertRule(rules, target.id, target.name, (prev) => ({
    id: target.id,
    name: prev?.name || target.name?.trim() || '',
    enabled: true,
    mode,
    whitelist: prev?.whitelist ?? [],
    blacklist: prev?.blacklist ?? [],
  }));
}

export function toggleGroupMember(
  rules: readonly GroupNsfwRule[],
  group: { id: string; name?: string },
  mode: GroupFilterMode,
  member: { id: string; name?: string },
): GroupNsfwRule[] {
  const memberId = normalizeId(member.id);
  if (!memberId) return [...rules];
  const memberName = member.name?.trim() ?? '';

  return upsertRule(rules, group.id, group.name, (prev) => {
    const base: GroupNsfwRule = prev ?? {
      id: group.id,
      name: group.name?.trim() ?? '',
      enabled: true,
      mode,
      whitelist: [],
      blacklist: [],
    };
    const key = mode === 'whitelist' ? 'whitelist' : 'blacklist';
    const current = base[key];
    const exists = current.some((entry) => entry.id === memberId);
    const nextMembers = exists
      ? current.filter((entry) => entry.id !== memberId)
      : [...current, { id: memberId, name: memberName }];
    return {
      ...base,
      enabled: true,
      mode,
      [key]: nextMembers,
    };
  });
}

export function clearGroupModeMembers(
  rules: readonly GroupNsfwRule[],
  groupId: string,
  mode: GroupFilterMode,
): GroupNsfwRule[] {
  const existing = findGroupRule(rules, groupId);
  if (!existing) return [...rules];
  const key = mode === 'whitelist' ? 'whitelist' : 'blacklist';
  return upsertRule(rules, groupId, existing.name, () => ({
    ...existing,
    [key]: [],
  }));
}

export function removeGroupMember(
  rules: readonly GroupNsfwRule[],
  groupId: string,
  mode: GroupFilterMode,
  memberId: string,
): GroupNsfwRule[] {
  const existing = findGroupRule(rules, groupId);
  if (!existing) return [...rules];
  const key = mode === 'whitelist' ? 'whitelist' : 'blacklist';
  return upsertRule(rules, groupId, existing.name, () => ({
    ...existing,
    [key]: existing[key].filter((entry) => entry.id !== memberId),
  }));
}

export function addGroupRule(
  rules: readonly GroupNsfwRule[],
  target: { id: string; name?: string },
): { nextRules: GroupNsfwRule[]; added: boolean } {
  const id = normalizeId(target.id);
  if (!id) return { nextRules: [...rules], added: false };
  const existing = findGroupRule(rules, id);
  if (existing) {
    if (!existing.enabled) {
      return {
        nextRules: upsertRule(rules, id, target.name, () => ({ ...existing, enabled: true })),
        added: false,
      };
    }
    return { nextRules: [...rules], added: false };
  }
  return {
    nextRules: upsertRule(rules, id, target.name, () => ({
      id,
      name: target.name?.trim() ?? '',
      enabled: true,
      mode: 'whitelist',
      whitelist: [],
      blacklist: [],
    })),
    added: true,
  };
}

export function removeGroupRule(rules: readonly GroupNsfwRule[], groupId: string): GroupNsfwRule[] {
  return rules.filter((rule) => rule.id !== groupId);
}

export interface BlurVisuals {
  blurPx: number;
  edgeScale: number;
}

export function computeBlurVisuals(blurStrength: number): BlurVisuals {
  const clamped = clampInt(blurStrength, MIN_BLUR_STRENGTH, MAX_BLUR_STRENGTH, DEFAULT_BLUR_STRENGTH);
  const normalized = clamped / 100;
  const blurPx = Math.round((2 + normalized ** 1.35 * 30) * 10) / 10;
  const edgeScale = Math.round((1 + Math.min(0.24, blurPx / 120)) * 1000) / 1000;
  return { blurPx, edgeScale };
}
