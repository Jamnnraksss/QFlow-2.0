
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessReadiness,
  REQUIRED_COLUMNS,
  REQUIRED_TABLES
} from '../src/readiness.js';

const base = () => ({
  tables: [...REQUIRED_TABLES],

  columns: {
    ...Object.fromEntries(
      Object.entries(REQUIRED_COLUMNS).map(([k, v]) => [k, [...v]])
    ),
    tickets: [...REQUIRED_COLUMNS.tickets, 'push_token']
  },

  activeWindows: [1, 2, 3],

  servicesByLevel: {
    elementary: 0,
    junior_high: 0,
    college: 10,
    senior_high: 10
  },

  adminCount: 1
});

test('complete schema and service coverage is ready for manual tests', () => {
  const r = assessReadiness(base());

  assert.equal(r.readyForQueueTests, true);
  assert.deepEqual(r.blockers, []);
  assert.deepEqual(r.warnings, []);
});

test('detect missing required service coverage and inactive windows', () => {
  const r = assessReadiness({
    ...base(),
    activeWindows: [1, 2],
    servicesByLevel: {
      elementary: 0,
      junior_high: 0,
      college: 0,
      senior_high: 10
    }
  });

  assert.equal(r.readyForQueueTests, false);
  assert.ok(r.blockers.some(x => x.includes('Window 3')));
  assert.ok(r.blockers.some(x => x.includes('College')));

  assert.ok(!r.blockers.some(x => x.includes('Elementary')));
  assert.ok(!r.blockers.some(x => x.includes('Junior High')));
});

test('detect missing schema without requiring database access', () => {
  const v = base();

  v.tables = v.tables.filter(x => x !== 'staff_accounts');
  v.columns.tickets = v.columns.tickets.filter(x => x !== 'window_id');

  const r = assessReadiness(v);

  assert.ok(r.blockers.some(x => x.includes('staff_accounts')));
  assert.ok(r.blockers.some(x => x.includes('tickets.window_id')));
});

test('warn for optional notification support and no administrator', () => {
  const v = base();

  v.columns.tickets = v.columns.tickets.filter(x => x !== 'push_token');
  v.adminCount = 0;

  const r = assessReadiness(v);

  assert.equal(r.readyForQueueTests, true);
  assert.equal(r.warnings.length, 2);
});

test('allow generalized queues for Elementary and Junior High', () => {
  const r = assessReadiness({
    ...base(),
    servicesByLevel: {
      elementary: 0,
      junior_high: 0,
      college: 10,
      senior_high: 10
    }
  });

  assert.equal(r.readyForQueueTests, true);
});

test('require services for College and Senior High', () => {
  const r = assessReadiness({
    ...base(),
    servicesByLevel: {
      elementary: 0,
      junior_high: 0,
      college: 0,
      senior_high: 0
    }
  });

  assert.equal(r.readyForQueueTests, false);
  assert.ok(r.blockers.some(x => x.includes('College')));
  assert.ok(r.blockers.some(x => x.includes('Senior High')));

  assert.ok(!r.blockers.some(x => x.includes('Elementary')));
  assert.ok(!r.blockers.some(x => x.includes('Junior High')));
});
