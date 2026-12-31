import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';

import { type MediaPrivacyConfig, readMediaPrivacyConfig } from './config.ts';

/**
 * Serializes read-modify-write config updates per plugin instance so rapid clicks
 * (e.g. checking several group members quickly) never overwrite each other with stale state.
 */
const queues = new WeakMap<RendererExtensionContext, { chain: Promise<void>; latest?: MediaPrivacyConfig }>();

export function updatePrivacyConfig(
  ctx: RendererExtensionContext,
  updater: (current: MediaPrivacyConfig) => Partial<MediaPrivacyConfig> | null,
): Promise<void> {
  let state = queues.get(ctx);
  if (!state) {
    state = { chain: Promise.resolve() };
    queues.set(ctx, state);
  }
  const queue = state;
  const next = queue.chain.then(async () => {
    const base = queue.latest ?? readMediaPrivacyConfig(ctx.config.get());
    const patch = updater(base);
    if (!patch) return;
    const merged: MediaPrivacyConfig = { ...base, ...patch };
    queue.latest = merged;
    try {
      await ctx.config.update(patch);
    } catch {
      queue.latest = undefined;
    }
  });
  queue.chain = next.then(() => {
    if (queue.chain === next) queue.latest = undefined;
  });
  return next;
}
