/**
 * Rule-based waiting time for three independent Registrar service windows.
 * Each ticket belongs to ONE window, and only that window's queue matters.
 * Priority tickets precede regular tickets; within a priority class, earlier wins.
 * Estimate assumes the service average, no new tickets, and available windows.
 */
function minutes(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 240) : 5;
}
function elapsedMinutes(value) {
  const seconds = Number(value);
  // Ignore negative, missing, and invalid elapsed durations rather than
  // allowing a bad timestamp to produce NaN or a misleading longer wait.
  return Number.isFinite(seconds) && seconds > 0 ? seconds / 60 : 0;
}
export function estimateWaitingTimes(counters, serving, waiting) {
  const availability = new Map(counters.map(counter => {
    const current = serving.find(t => Number(t.counter_id) === Number(counter.id));
    return [Number(counter.id), current
      ? Math.max(0, minutes(current.avg_service_minutes) - elapsedMinutes(current.elapsed_seconds))
      : 0];
  }));
  return waiting.map(ticket => {
    const windowId = Number(ticket.window_id);
    if (!availability.has(windowId)) {
      return { ...ticket, estimatedWaitMinutes: null };
    }
    const estimate = Math.ceil(availability.get(windowId));
    availability.set(windowId, availability.get(windowId) + minutes(ticket.avg_service_minutes));
    return { ...ticket, estimatedWaitMinutes: estimate };
  });
}
