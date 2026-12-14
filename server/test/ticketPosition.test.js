import test from 'node:test';
import assert from 'node:assert/strict';
import { countTicketsAhead } from '../src/ticketPosition.js';

const waiting = [
  { ticket_number:'Q-11',window_id:1 }, // priority
  { ticket_number:'Q-20',window_id:2 },
  { ticket_number:'Q-12',window_id:1 },
  { ticket_number:'Q-13',window_id:1 },
];

test('position excludes other-window tickets but includes currently serving ticket', () => {
  const serving=[{counter_id:1},{counter_id:2}];
  assert.equal(countTicketsAhead('Q-13',1,waiting,serving),3);
  assert.equal(countTicketsAhead('Q-20',2,waiting,serving),1);
});

test('position without currently serving tickets counts waiting in priority/FIFO order', () => {
  assert.equal(countTicketsAhead('Q-11',1,waiting,[]),0);
  assert.equal(countTicketsAhead('Q-13',1,waiting,[]),2);
});

test('unknown or completed ticket has no waiting position', () => {
  assert.equal(countTicketsAhead('Q-999',1,waiting,[]),null);
});
