
// Expo push API client. Queue processing must never depend on an external push service.
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPT_URL = 'https://exp.host/--/api/v2/push/getReceipts';

export function isExpoPushToken(token) {
  return (
    typeof token === 'string' &&
    token.length <= 256 &&
    /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)
  );
}

export async function sendTurnNotification(
  token,
  ticketNumber,
  windowId,
  fetchClient = fetch
) {
  if (!isExpoPushToken(token)) return null;

  const response = await fetchClient(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      to: token,

      // Data-only push allows the registered background task
      // to process the queue announcement.
      data: {
        type: 'qflow_turn',
        ticketNumber: String(ticketNumber),
        windowId: String(windowId),
      },

      priority: 'high',
      ttl: 120,
    }),
    signal: AbortSignal.timeout(7000),
  });

  if (!response.ok) {
    throw Error(`Expo push service returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const ticket = Array.isArray(payload?.data)
    ? payload.data[0]
    : payload?.data;

  if (ticket?.status !== 'ok') {
    throw Error(
      ticket?.message ||
      'Expo push service did not accept the notification'
    );
  }

  // Check the delivery receipt separately.
  return ticket.id || null;
}

export async function getExpoPushReceipt(
  receiptId,
  fetchClient = fetch
) {
  if (typeof receiptId !== 'string' || !receiptId) return null;

  const response = await fetchClient(EXPO_RECEIPT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      ids: [receiptId],
    }),
    signal: AbortSignal.timeout(7000),
  });

  if (!response.ok) {
    throw Error(`Expo receipt service returned HTTP ${response.status}`);
  }

  const payload = await response.json();

  return payload?.data?.[receiptId] || null;
}
