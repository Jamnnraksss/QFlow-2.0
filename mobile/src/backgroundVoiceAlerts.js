
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';

const BACKGROUND_TURN_TASK = 'QFLOW_BACKGROUND_TURN_VOICE_ALERT';

function buildTurnAnnouncement(ticketNumber, windowId) {
  return `Queue number ${ticketNumber}. You are now being called at the Registrar. Please proceed to your assigned window, Window ${windowId}.`;
}

TaskManager.defineTask(BACKGROUND_TURN_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[voice-alert] Background task failed:', error.message);
    return;
  }

  let notificationData = {};

  try {
    if (data?.data?.dataString) {
      notificationData = JSON.parse(data.data.dataString);
    } else {
      notificationData =
        data?.notification?.request?.content?.data || {};
    }
  } catch (e) {
    console.warn('[voice-alert] Could not read notification data:', e);
    return;
  }

  if (notificationData.type !== 'qflow_turn') return;

  const ticketNumber = String(notificationData.ticketNumber || '').trim();
  const windowId = String(notificationData.windowId || '').trim();

  if (!ticketNumber || !windowId) {
    console.warn('[voice-alert] Missing ticket number or window.');
    return;
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'QFlow - Your turn!',
        body: `Ticket ${ticketNumber}: please proceed to Window ${windowId}.`,
        sound: 'default',
        channelId: 'qflow-turn',
        data: {
          type: 'qflow_turn',
          ticketNumber,
          windowId,
        },
      },
      trigger: null,
    });
  } catch (e) {
    console.warn('[voice-alert] Local notification failed:', e.message);
  }

  try {
    await Speech.stop();

    await new Promise(resolve => {
      let finished = false;
      let timeout;

      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        resolve();
      };

      timeout = setTimeout(finish, 12000);

      Speech.speak(buildTurnAnnouncement(ticketNumber, windowId), {
        language: 'en-US',
        rate: 0.95,
        volume: 1,
        onDone: finish,
        onStopped: finish,
        onError: finish,
      });
    });
  } catch (e) {
    console.warn('[voice-alert] Speech failed:', e.message);
  }
});

export async function registerBackgroundVoiceAlerts() {
  const registered = await TaskManager.isTaskRegisteredAsync(
    BACKGROUND_TURN_TASK
  );

  if (!registered) {
    await Notifications.registerTaskAsync(BACKGROUND_TURN_TASK);
  }
}
