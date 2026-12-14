// Date and educational-level history filters. No customer identity is returned.
import { LEVELS, windowForLevel } from './queueRules.js';

export const HISTORY_PAGE_SIZE = 25;
export function isValidHistoryDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y,m,d] = date.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const parsed = new Date(Date.UTC(y,m-1,d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth()+1 === m && parsed.getUTCDate() === d;
}
export function allowedHistoryLevels(role, windowId) {
  return Object.keys(LEVELS).filter(level => role === 'admin' || windowForLevel(level) === windowId);
}
export function parseHistoryFilters(query, role, windowId) {
  const date = query.date;
  const level = query.level;
  const pageText = String(query.page ?? '1');
  if (!isValidHistoryDate(date)) throw new Error('Choose a valid ticket date.');
  if (typeof level !== 'string' || !Object.hasOwn(LEVELS,level))
    throw new Error('Choose an educational level.');
  if (!allowedHistoryLevels(role,windowId).includes(level))
    throw new Error('You can only view records for your assigned window.');
  if (!/^[1-9]\d*$/.test(pageText) || Number(pageText)>10000)
    throw new Error('Invalid history page.');
  const page=Number(pageText);
  return {date,level,page,pageSize:HISTORY_PAGE_SIZE,offset:(page-1)*HISTORY_PAGE_SIZE,
    restrictedWindow:role==='admin'?null:windowId};
}
