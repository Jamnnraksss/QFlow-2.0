import test from 'node:test';
import assert from 'node:assert/strict';
import { isExpoPushToken, sendTurnNotification, getExpoPushReceipt } from '../src/pushNotifications.js';

test('only Expo push tokens with recognized prefixes are accepted', () => {
  assert.equal(isExpoPushToken('ExponentPushToken[abcDEF123_-]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[abc123]'), true);
  for (const value of [null, '', 'https://example.com', 'evil[token]', 'ExponentPushToken[]', 'ExponentPushToken[bad!token]']) {
    assert.equal(isExpoPushToken(value), false);
  }
});

test('send turn notification and return the Expo receipt ID without personal data', async () => {
  let sent;
  const fake = async (url, options) => {
    assert.equal(url, 'https://exp.host/--/api/v2/push/send');
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ data: { status: 'ok', id: 'fake-receipt' } }) };
  };
  assert.equal(await sendTurnNotification('ExponentPushToken[abc123]', 'Q-0021', 3, fake), 'fake-receipt');
  assert.equal(sent.title, undefined);
  assert.equal(sent.body, undefined);
  assert.deepEqual(sent.data, { type: 'qflow_turn', ticketNumber: 'Q-0021', windowId: 3 });
  assert.equal(sent.priority, 'high');
});

test('push service failures are surfaced and invalid tokens are ignored', async () => {
  const fake = async () => ({ ok: false, status: 503 });
  await assert.rejects(sendTurnNotification('ExpoPushToken[abc]', 'Q-0001', 1, fake), /503/);
  assert.equal(await sendTurnNotification('wrong', 'Q-0001', 1, fake), null);
});

test('delivery receipt reports the receipt payload', async () => {
  const fake = async (url, options) => {
    assert.equal(url, 'https://exp.host/--/api/v2/push/getReceipts');
    assert.deepEqual(JSON.parse(options.body), { ids: ['receipt-1'] });
    return { ok: true, json: async () => ({ data: { 'receipt-1': { status: 'error', message: 'DeviceNotRegistered' } } }) };
  };
  assert.deepEqual(await getExpoPushReceipt('receipt-1', fake), { status: 'error', message: 'DeviceNotRegistered' });
});
