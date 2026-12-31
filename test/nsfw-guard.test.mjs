import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addTarget,
  computeBlurVisuals,
  defaultMediaPrivacyConfig,
  formatShortLabel,
  hasTarget,
  isMediaProtected,
  isSupportedMediaSegment,
  MAX_BLUR_STRENGTH,
  MIN_BLUR_STRENGTH,
  readMediaPrivacyConfig,
  removeTarget,
  resolveGroupId,
  resolveSenderId,
  toggleTarget,
} from '../src/config.ts';
import {
  friendDisplayName,
  groupDisplayName,
  loadContactNameCatalog,
  memberDisplayName,
  resolveGroupName,
  resolveUserName,
} from '../src/contacts.ts';

test('readMediaPrivacyConfig normalizes defaults, clamps blur, and migrates legacy string targets', () => {
  assert.deepEqual(readMediaPrivacyConfig(undefined), defaultMediaPrivacyConfig);
  assert.deepEqual(
    readMediaPrivacyConfig({
      blurStrength: 999,
      enabledGroups: ['10001', { id: '10002', name: '测试群' }, '10001', { id: '  ' }],
      enabledUsers: [20001, { id: '20002', name: '群友A' }],
    }),
    {
      blurStrength: MAX_BLUR_STRENGTH,
      enabledGroups: [
        { id: '10001', name: '' },
        { id: '10002', name: '测试群' },
      ],
      enabledUsers: [
        { id: '20001', name: '' },
        { id: '20002', name: '群友A' },
      ],
    },
  );
  assert.equal(readMediaPrivacyConfig({ blurStrength: -10 }).blurStrength, MIN_BLUR_STRENGTH);
  assert.equal(readMediaPrivacyConfig({ mosaicStrength: 68 }).blurStrength, 68);
});

test('target list helpers toggle, add, update name, and remove cleanly', () => {
  const toggledOn = toggleTarget([], { id: '12345', name: '画图群' });
  assert.equal(toggledOn.enabled, true);
  assert.deepEqual(toggledOn.nextList, [{ id: '12345', name: '画图群' }]);

  const duplicateAdd = addTarget(toggledOn.nextList, { id: '12345', name: '新群名' });
  assert.equal(duplicateAdd.added, false);
  assert.deepEqual(duplicateAdd.nextList, [{ id: '12345', name: '新群名' }]);

  const secondAdd = addTarget(duplicateAdd.nextList, { id: '67890' });
  assert.equal(secondAdd.added, true);
  assert.equal(secondAdd.nextList.length, 2);

  const removed = removeTarget(secondAdd.nextList, '12345');
  assert.deepEqual(removed, [{ id: '67890', name: '' }]);

  const toggledOff = toggleTarget(removed, { id: '67890' });
  assert.equal(toggledOff.enabled, false);
  assert.deepEqual(toggledOff.nextList, []);
});

test('isMediaProtected protects enabled groups and enabled users independently', () => {
  const config = {
    ...defaultMediaPrivacyConfig,
    enabledGroups: [{ id: '11111', name: '群A' }],
    enabledUsers: [{ id: '88888', name: '用户X' }],
  };

  // Protected group blurs any sender
  assert.equal(isMediaProtected(config, '11111', '99999'), true);
  // Unprotected group blurs only protected sender
  assert.equal(isMediaProtected(config, '22222', '88888'), true);
  assert.equal(isMediaProtected(config, '22222', '99999'), false);
  // Private chat with protected sender blurs their messages
  assert.equal(isMediaProtected(config, undefined, '88888'), true);
  assert.equal(isMediaProtected(config, undefined, '99999'), false);

  assert.equal(hasTarget(config.enabledGroups, '11111'), true);
  assert.equal(hasTarget(config.enabledUsers, '88888'), true);
});

test('resolveGroupId, resolveSenderId, blur curve, and label formatting work accurately', () => {
  assert.equal(resolveGroupId({ peer: { scene: 'group', uin: 12345 } }), '12345');
  assert.equal(resolveGroupId({ peer: { scene: 'friend', uin: 12345 } }), undefined);
  assert.equal(resolveGroupId(undefined, undefined, 'group:55555'), '55555');

  assert.equal(resolveSenderId({ peer: { scene: 'group', uin: 1 }, sender: { uin: 77777, name: 'A' }, outgoing: false }), '77777');
  assert.equal(resolveSenderId(undefined, { peer: { scene: 'friend', uin: 66666 }, outgoing: false }), '66666');
  assert.equal(resolveSenderId(undefined, { peer: { scene: 'friend', uin: 66666 }, outgoing: true }), undefined);
  assert.equal(resolveSenderId(undefined, undefined, 'friend:44444'), '44444');

  const light = computeBlurVisuals(10);
  const medium = computeBlurVisuals(55);
  const heavy = computeBlurVisuals(100);
  assert.ok(light.blurPx > 0 && light.blurPx < medium.blurPx && medium.blurPx < heavy.blurPx);

  assert.equal(formatShortLabel('很长很长很长很长的昵称测试', '12345', 8), '很长很长很长很…');
  assert.equal(formatShortLabel('', '12345'), '12345');

  assert.equal(isSupportedMediaSegment({ type: 'image', fileId: '1', width: 10, height: 10, summary: '' }), true);
  assert.equal(isSupportedMediaSegment({ type: 'market-face', url: 'https://x', summary: '' }), true);
  assert.equal(isSupportedMediaSegment({ type: 'video', fileId: '1', width: 10, height: 10, duration: 1 }), true);
  assert.equal(isSupportedMediaSegment({ type: 'text', text: 'hi' }), false);
});

test('contact display names and catalog lookup resolve groups, friends, and group members', async () => {
  assert.equal(groupDisplayName({ name: '画师群', remark: '摸鱼画群' }), '摸鱼画群');
  assert.equal(groupDisplayName({ name: '画师群', remark: '' }), '画师群');
  assert.equal(friendDisplayName({ nickname: 'Alice', remark: '小爱' }), '小爱');
  assert.equal(friendDisplayName({ nickname: 'Alice', remark: '' }), 'Alice');
  assert.equal(memberDisplayName({ nickname: 'Bob', card: '群名片Bob' }), '群名片Bob');
  assert.equal(memberDisplayName({ nickname: 'Bob', card: '' }), 'Bob');

  const fakeCtx = {
    workspace: {
      getActiveChat: () => ({ peer: { scene: 'group', uin: 10001 } }),
    },
    contacts: {
      listGroups: async () => [
        { uin: 10001, name: '原群名', remark: '备注群名' },
        { uin: 10002, name: '二群', remark: '' },
      ],
      listFriends: async () => [{ uin: 20001, nickname: '好友昵称', remark: '好友备注' }],
      getGroup: async (uin) => (uin === 10002 ? { uin: 10002, name: '二群', remark: '' } : null),
      getFriend: async (uin) => (uin === 20001 ? { uin: 20001, nickname: '好友昵称', remark: '好友备注' } : null),
      getGroupMembers: async (groupUin) =>
        groupUin === 10001 ? [{ uin: 30001, nickname: '群成员原名', card: '群内昵称' }] : [],
    },
  };

  const catalog = await loadContactNameCatalog(fakeCtx, {
    unresolvedUserIds: ['20001', '30001'],
    preferredGroupIds: ['10002'],
  });
  assert.equal(catalog.groups.get('10001'), '备注群名');
  assert.equal(catalog.groups.get('10002'), '二群');
  assert.equal(catalog.users.get('20001'), '好友备注');
  assert.equal(catalog.users.get('30001'), '群内昵称');

  assert.equal(await resolveGroupName(fakeCtx, 10002), '二群');
  assert.equal(await resolveUserName(fakeCtx, 20001), '好友备注');
  assert.equal(await resolveUserName(fakeCtx, 30001, { groupUin: 10001 }), '群内昵称');
});
