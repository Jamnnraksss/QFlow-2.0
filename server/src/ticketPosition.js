/**
 * Count tickets scheduled before this waiting ticket within its own window.
 * The board's waiting array is already priority-first and FIFO within class.
 * A ticket that is currently being served also has the window occupied.
 * No other-window tickets are counted.
 */
export function countTicketsAhead(ticketNumber, windowId, waiting, serving) {
  const index = waiting.findIndex(t => t.ticket_number === ticketNumber);
  if (index < 0) return null;
  const id = Number(windowId);
  const queuedBefore = waiting.slice(0, index)
    .filter(t => Number(t.window_id) === id).length;
  const currentlyServing = serving.filter(t => Number(t.counter_id) === id).length;
  return queuedBefore + currentlyServing;
}
