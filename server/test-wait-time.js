
import { estimateWaitingTimes } from './src/waitTime.js';
import { countTicketsAhead } from './src/ticketPosition.js';

// Simulated Registrar windows
const counters = [
  { id: 1, label: 'Window 1' },
  { id: 2, label: 'Window 2' },
  { id: 3, label: 'Window 3' }
];

// Simulated tickets currently being served
const serving = [
  {
    ticket_number: 'Q-TEST-100',
    counter_id: 1,
    avg_service_minutes: 5,
    elapsed_seconds: 120
  }
];

// Simulated waiting tickets, already sorted by priority and arrival order
const waiting = [
  {
    ticket_number: 'Q-TEST-001',
    window_id: 1,
    priority_type: 'PWD',
    avg_service_minutes: 5
  },
  {
    ticket_number: 'Q-TEST-002',
    window_id: 1,
    priority_type: 'Senior Citizen',
    avg_service_minutes: 4
  },
  {
    ticket_number: 'Q-TEST-003',
    window_id: 1,
    priority_type: 'Regular',
    avg_service_minutes: 6
  },
  {
    ticket_number: 'Q-TEST-004',
    window_id: 2,
    priority_type: 'Regular',
    avg_service_minutes: 6
  },
  {
    ticket_number: 'Q-TEST-005',
    window_id: 2,
    priority_type: 'Regular',
    avg_service_minutes: 6
  }
];

console.log('\n===== QFLOW WAIT-TIME TEST =====\n');

const estimated = estimateWaitingTimes(counters, serving, waiting);

console.log('WAITING-TIME ESTIMATES');

for (const ticket of estimated) {
  console.log(
    `${ticket.ticket_number} | Window ${ticket.window_id} | ` +
    `${ticket.priority_type} | Estimated wait: ` +
    `${ticket.estimatedWaitMinutes} minute(s)`
  );
}

console.log('\nQUEUE POSITIONS');

for (const ticket of estimated) {
  const ahead = countTicketsAhead(
    ticket.ticket_number,
    ticket.window_id,
    estimated,
    serving
  );

  console.log(
    `${ticket.ticket_number} | Window ${ticket.window_id} | ` +
    `People ahead: ${ahead}`
  );
}

console.log('\n===== TEST COMPLETE =====\n');
