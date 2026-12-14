
import { LEVELS } from './queueRules.js';

export const REQUIRED_TABLES = ['services','service_levels','counters','tickets','staff_accounts'];

export const REQUIRED_COLUMNS = {
  tickets: ['service_id','ticket_number','status','education_level','window_id','cancel_token_hash'],
  staff_accounts: ['role','password_hash','auth_version'],
  services: ['active','avg_service_minutes'],
};

/** Inspect an aggregate snapshot; never return personal information or credentials. */
export function assessReadiness({tables=[],columns={},activeWindows=[],servicesByLevel={},adminCount=0}) {
  const blockers=[];
  const warnings=[];

  for(const table of REQUIRED_TABLES) {
    if (!tables.includes(table)) blockers.push(`Missing table: ${table}`);
  }

  for(const [table,names] of Object.entries(REQUIRED_COLUMNS)) {
    if (!tables.includes(table)) continue;

    for(const name of names) {
      if (!Array.isArray(columns[table]) || !columns[table].includes(name))
        blockers.push(`Missing column: ${table}.${name}`);
    }
  }

  for(const id of [1,2,3]) {
    if (!activeWindows.includes(id))
      blockers.push(`Registrar Window ${id} is not active`);
  }

  // Elementary and Junior High use a generalized queue.
  // Only College and Senior High require configured Registrar services.
  for(const level of ['college','senior_high']) {
    const info = LEVELS[level];

    if (Number(servicesByLevel[level]||0)===0)
      blockers.push(`No active Registrar services for ${info.label}`);
  }

  if (tables.includes('tickets') && !columns.tickets?.includes('push_token'))
    warnings.push('Optional notification migration has not been applied (tickets.push_token).');

  if (tables.includes('staff_accounts') && columns.staff_accounts?.includes('role') && !adminCount)
    warnings.push('No active catalog administrator account. Promote a trusted staff account before catalog setup.');

  return {blockers,warnings,readyForQueueTests:blockers.length===0};
}
