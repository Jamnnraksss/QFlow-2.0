import { LEVELS } from './queueRules.js';

const MAX_NAME = 120;
const MAX_MINUTES = 240;
export function parseServicePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw Error('Enter the service details.');
  if (typeof payload.name !== 'string') throw Error('Enter a service name.');
  const name = payload.name.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_NAME) throw Error('Service name must contain 1–120 characters.');
  const rawTime = payload.avgServiceMinutes;
  if (!(typeof rawTime === 'number' || (typeof rawTime === 'string' && /^\d+$/.test(rawTime))))
    throw Error('Estimated service time must be a whole number of minutes.');
  const avgServiceMinutes = Number(rawTime);
  if (!Number.isSafeInteger(avgServiceMinutes) || avgServiceMinutes < 1 || avgServiceMinutes > MAX_MINUTES)
    throw Error('Estimated service time must be between 1 and 240 minutes.');
  if (!Array.isArray(payload.levels) || !payload.levels.length || payload.levels.length > Object.keys(LEVELS).length)
    throw Error('Select at least one educational level.');
  if (!payload.levels.every(x => typeof x === 'string' && Object.hasOwn(LEVELS,x)))
    throw Error('Unknown educational level.');
  if (new Set(payload.levels).size !== payload.levels.length)
    throw Error('Educational levels must not be repeated.');
  if (typeof payload.active !== 'boolean') throw Error('Choose whether the service is active.');
  return { name, avgServiceMinutes, levels: payload.levels, active: payload.active };
}
