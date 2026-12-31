import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addGroupRule,
  clearGroupModeMembers,
  computeBlurVisuals,
  defaultMediaPrivacyConfig,
  findGroupRule,
  isGroupRuleActive,
  isMediaProtected,
  isSupportedMediaSegment,
  MAX_BLUR_STRENGTH,
  MIN_BLUR_STRENGTH,
  readMediaPrivacyConfig,
  removeGroupMember,
  removeGroupRule,
  resolveGroupId,
  resolveSenderId,
  setGroupEnabled,
  setGroupMode,
  toggleGroupEnabled,
  toggleGroupMember,
} from '../src/config.ts';
import { updatePrivacyConfig } from '../src/config-queue.ts';
import {
  friendDisplayName,
  groupAvatarUrl,
  groupDisplayName,
  loadContactNameCatalog,
  memberDisplayName,
  resolveGroupName,
  resolveUserName,
  userAvatarUrl,
} from '../src/contacts.ts';

test('readMediaPrivacyConfig normalizes defaults, clamps blur, and migrates legacy enabledGroups', () => {
  assert.deepEqual(readMediaPrivacyConfig(undefined), defaultMediaPrivacyConfig);
  assert.equal(readMediaPrivacyConfig({ blurStrength: 999 }).blurStrength, MAX_BLUR_STRENGTH);
  assert.equal(readMediaPrivacyConfig({ blurStrength: -5 }).blurStrength, MIN_BLUR_STRENGTH);

  const migrated = readMediaPrivacyConfig({
    blurStrength: 60,
    enabledGroups: ['10001', { id: '10002', name: '测试群' }],
  });
  assert.deepEqual(migrated.groupRules, [
    { id: '10001', name: '', enabled: true, mode: 'whitelist', whitelist: [], blacklist: [] },
    { id: '10002', name: '测试群', enabled: true, mode: 'whitelist', whitelist: [], blacklist: [] },
  ]);
});

test('whitelist mode blurs everyone in group except whitelisted members', () => {
  let rules = toggleGroupEnabled([], { id: '10001', name: '画群' }).nextRules;
  rules = toggleGroupMember(rules, { id: '10001', name: '画群' }, 'whitelist', { id: '20001', name: '群主' });

  const config = { ...defaultMediaPrivacyConfig, groupRules: rules };
  assert.equal(isGroupRuleActive(findGroupRule(rules, '10001')), true);
  // Whitelisted member is NOT blurred
  assert.equal(isMediaProtected(config, '10001', '20001'), false);
  // Other members in the group ARE blurred
  assert.equal(isMediaProtected(config, '10001', '20002'), true);
  // Other groups and private chats are NOT blurred
  assert.equal(isMediaProtected(config, '99999', '20002'), false);
  assert.equal(isMediaProtected(config, undefined, '20002'), false);
});

test('blacklist mode blurs only blacklisted members in group', () => {
  let rules = setGroupMode([], { id: '10001', name: '闲聊群' }, 'blacklist');
  assert.equal(isGroupRuleActive(findGroupRule(rules, '10001')), false);

  rules = toggleGroupMember(rules, { id: '10001', name: '闲聊群' }, 'blacklist', { id: '30001', name: '色图哥' });
  const config = { ...defaultMediaPrivacyConfig, groupRules: rules };
  assert.equal(isGroupRuleActive(findGroupRule(rules, '10001')), true);
  // Blacklisted member IS blurred
  assert.equal(isMediaProtected(config, '10001', '30001'), true);
  // Other members in the group are NOT blurred
  assert.equal(isMediaProtected(config, '10001', '30002'), false);
  // Blacklisted member in another group is NOT blurred
  assert.equal(isMediaProtected(config, '10002', '30001'), false);
});

test('toggling group enabled preserves member lists, and member/rule removal works cleanly', () => {
  let rules = toggleGroupMember([], { id: '10001', name: '测试群' }, 'blacklist', { id: '30001', name: 'A' });
  // Pause group protection: preserves blacklist members
  const paused = toggleGroupEnabled(rules, { id: '10001', name: '测试群' });
  assert.equal(paused.enabled, false);
  assert.equal(paused.nextRules.length, 1);
  assert.equal(paused.nextRules[0]?.enabled, false);
  assert.equal(paused.nextRules[0]?.blacklist.length, 1);

  // Resume group protection
  const resumed = toggleGroupEnabled(paused.nextRules, { id: '10001', name: '测试群' });
  assert.equal(resumed.enabled, true);
  assert.equal(resumed.nextRules[0]?.mode, 'blacklist');
  assert.equal(resumed.nextRules[0]?.blacklist.length, 1);

  // Remove member & clear
  rules = removeGroupMember(resumed.nextRules, '10001', 'blacklist', '30001');
  assert.equal(rules[0]?.blacklist.length, 0);

  rules = toggleGroupMember(rules, { id: '10001', name: '测试群' }, 'whitelist', { id: '20001', name: 'B' });
  rules = clearGroupModeMembers(rules, '10001', 'whitelist');
  assert.equal(rules[0]?.whitelist.length, 0);

  // Add and remove rule
  const added = addGroupRule(rules, { id: '10002', name: '二群' });
  assert.equal(added.added, true);
  assert.equal(added.nextRules.length, 2);
  assert.equal(removeGroupRule(added.nextRules, '10002').length, 1);
});

test('peer/sender resolution, blur curve, segment filter, and contact name catalog work accurately', async () => {
  assert.equal(resolveGroupId({ peer: { scene: 'group', uin: 12345 } }), '12345');
  assert.equal(resolveGroupId({ peer: { scene: 'friend', uin: 12345 } }), undefined);
  assert.equal(resolveGroupId(undefined, undefined, 'group:55555'), '55555');
  assert.equal(resolveSenderId({ sender: { uin: 77777, name: 'A' } }), '77777');
  assert.equal(resolveSenderId(undefined), undefined);

  const light = computeBlurVisuals(10);
  const medium = computeBlurVisuals(55);
  const heavy = computeBlurVisuals(100);
  assert.ok(light.blurPx > 0 && light.blurPx < medium.blurPx && medium.blurPx < heavy.blurPx);

  assert.equal(isSupportedMediaSegment({ type: 'image', fileId: '1', width: 10, height: 10, summary: '' }), true);
  assert.equal(isSupportedMediaSegment({ type: 'market-face', url: 'https://x', summary: '' }), true);
  assert.equal(isSupportedMediaSegment({ type: 'video', fileId: '1', width: 10, height: 10, duration: 1 }), true);
  assert.equal(isSupportedMediaSegment({ type: 'text', text: 'hi' }), false);

  assert.equal(groupDisplayName({ name: '画师群', remark: '摸鱼画群' }), '摸鱼画群');
  assert.equal(friendDisplayName({ nickname: 'Alice', remark: '' }), 'Alice');
  assert.equal(memberDisplayName({ nickname: 'Bob', card: '群名片Bob' }), '群名片Bob');

  const fakeCtx = {
    workspace: {
      getActiveChat: () => ({ peer: { scene: 'group', uin: 10001 } }),
    },
    contacts: {
      listGroups: async () => [{ uin: 10001, name: '原群名', remark: '备注群名' }],
      listFriends: async () => [{ uin: 20001, nickname: '好友昵称', remark: '好友备注' }],
      getGroup: async (uin) => (uin === 10001 ? { uin: 10001, name: '原群名', remark: '备注群名' } : null),
      getFriend: async (uin) => (uin === 20001 ? { uin: 20001, nickname: '好友昵称', remark: '好友备注' } : null),
      getGroupMembers: async (groupUin) =>
        groupUin === 10001 ? [{ uin: 30001, nickname: '群成员原名', card: '群内昵称' }] : [],
    },
  };

  const catalog = await loadContactNameCatalog(fakeCtx, {
    unresolvedUserIds: ['20001', '30001'],
    preferredGroupIds: ['10001'],
  });
  assert.equal(catalog.groups.get('10001'), '备注群名');
  assert.equal(catalog.users.get('20001'), '好友备注');
  assert.equal(catalog.users.get('30001'), '群内昵称');
  assert.equal(await resolveGroupName(fakeCtx, 10001), '备注群名');
  assert.equal(await resolveUserName(fakeCtx, 30001, { groupUin: 10001 }), '群内昵称');
  assert.equal(userAvatarUrl('1843458386'), '/avatars/friend/1843458386/100');
  assert.equal(groupAvatarUrl(10001), '/avatars/group/10001/100');
  assert.equal(userAvatarUrl('invalid'), undefined);
});

test('setGroupEnabled pauses without deleting rule and updatePrivacyConfig serializes rapid clicks', async () => {
  const initial = addGroupRule([], { id: '10001', name: '测试群' }).nextRules;
  const paused = setGroupEnabled(initial, '10001', false);
  assert.equal(paused.length, 1);
  assert.equal(paused[0]?.enabled, false);
  const resumed = setGroupEnabled(paused, '10001', true);
  assert.equal(resumed[0]?.enabled, true);

  // Simulate slow IPC where two rapid clicks fire before the first update resolves.
  let persisted = { blurStrength: 55, groupRules: [] };
  const fakeCtx = {
    config: {
      get: () => persisted,
      update: async (patch) => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        persisted = { ...persisted, ...patch };
      },
    },
  };

  const p1 = updatePrivacyConfig(fakeCtx, (latest) => ({
    groupRules: toggleGroupMember(latest.groupRules, { id: '10001', name: '群' }, 'blacklist', {
      id: '20001',
      name: 'A',
    }),
  }));
  const p2 = updatePrivacyConfig(fakeCtx, (latest) => ({
    groupRules: toggleGroupMember(latest.groupRules, { id: '10001', name: '群' }, 'blacklist', {
      id: '20002',
      name: 'B',
    }),
  }));
  await Promise.all([p1, p2]);

  const rule = findGroupRule(persisted.groupRules, '10001');
  assert.deepEqual(
    rule?.blacklist.map((m) => m.id),
    ['20001', '20002'],
  );
});
