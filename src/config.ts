import type { ChatMessage, Peer, Segment } from '@acidify/cecilia-plugin-sdk/model';
import type { ContentFileContext } from '@acidify/cecilia-plugin-sdk/renderer';

export interface ManagedTarget {
  id: string;
  name: string;
}

export interface MediaPrivacyConfig {
  /** Gaussian blur intensity percentage (1–100). */
  blurStrength: number;
  /** Groups with NSFW protection enabled. */
  enabledGroups: ManagedTarget[];
  /** Users with NSFW protection enabled. */
  enabledUsers: ManagedTarget[];
}

export const DEFAULT_BLUR_STRENGTH = 55;
export const MIN_BLUR_STRENGTH = 1;
export const MAX_BLUR_STRENGTH = 100;

export const defaultMediaPrivacyConfig: MediaPrivacyConfig = {
  blurStrength: DEFAULT_BLUR_STRENGTH,
  enabledGroups: [],
  enabledUsers: [],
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

export function readMediaPrivacyConfig(raw: Record<string, unknown> | undefined): MediaPrivacyConfig {
  const source = raw ?? {};
  const rawBlur = source.blurStrength !== undefined ? source.blurStrength : source.mosaicStrength;
  return {
    blurStrength: clampInt(rawBlur, MIN_BLUR_STRENGTH, MAX_BLUR_STRENGTH, DEFAULT_BLUR_STRENGTH),
    enabledGroups: normalizeTargetList(source.enabledGroups),
    enabledUsers: normalizeTargetList(source.enabledUsers),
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

export function resolveSenderId(
  message?: Pick<ChatMessage, 'sender' | 'peer' | 'outgoing'>,
  fileContext?: Pick<ContentFileContext, 'peer' | 'outgoing'>,
  peerKey?: string,
  activePeer?: Peer,
): string | undefined {
  if (message?.sender?.uin) {
    return String(message.sender.uin);
  }
  if (fileContext?.peer.scene === 'friend' && !fileContext.outgoing) {
    return String(fileContext.peer.uin);
  }
  if (typeof peerKey === 'string' && peerKey.startsWith('friend:')) {
    return peerKey.slice('friend:'.length);
  }
  if (activePeer?.scene === 'friend') {
    return String(activePeer.uin);
  }
  return undefined;
}

export function hasTarget(list: readonly ManagedTarget[], id: string | undefined): boolean {
  return id !== undefined && list.some((entry) => entry.id === id);
}

export function isMediaProtected(
  config: MediaPrivacyConfig,
  groupId: string | undefined,
  senderId: string | undefined,
): boolean {
  return hasTarget(config.enabledGroups, groupId) || hasTarget(config.enabledUsers, senderId);
}

export function toggleTarget(
  list: readonly ManagedTarget[],
  target: { id: string; name?: string },
): { nextList: ManagedTarget[]; enabled: boolean } {
  const id = normalizeId(target.id);
  const name = target.name?.trim() ?? '';
  const normalized = normalizeTargetList(list);
  if (!id) return { nextList: normalized, enabled: false };
  if (normalized.some((item) => item.id === id)) {
    return {
      nextList: normalized.filter((item) => item.id !== id),
      enabled: false,
    };
  }
  return {
    nextList: [...normalized, { id, name }],
    enabled: true,
  };
}

export function addTarget(
  list: readonly ManagedTarget[],
  target: { id: string; name?: string },
): { nextList: ManagedTarget[]; added: boolean } {
  const id = normalizeId(target.id);
  const name = target.name?.trim() ?? '';
  const normalized = normalizeTargetList(list);
  if (!id) return { nextList: normalized, added: false };
  const existingIndex = normalized.findIndex((item) => item.id === id);
  if (existingIndex !== -1) {
    const existing = normalized[existingIndex];
    if (name && existing && existing.name !== name) {
      const updated = [...normalized];
      updated[existingIndex] = { id, name };
      return { nextList: updated, added: false };
    }
    return { nextList: normalized, added: false };
  }
  return {
    nextList: [...normalized, { id, name }],
    added: true,
  };
}

export function removeTarget(list: readonly ManagedTarget[], id: string): ManagedTarget[] {
  const normalized = normalizeTargetList(list);
  return normalized.filter((item) => item.id !== id);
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

export function formatShortLabel(name: string | undefined, fallbackId: string, maxLength = 12): string {
  const trimmed = name?.trim() ?? '';
  if (!trimmed) return fallbackId;
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1)}…`;
}
