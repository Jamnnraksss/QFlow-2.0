// One fixed Registrar service window per educational level.
// Elementary and Junior High share Window 1 but can offer different services.
export const LEVELS = Object.freeze({
  elementary: { label: 'Elementary / Grade School', windowId: 1 },
  junior_high: { label: 'Junior High School', windowId: 1 },
  college: { label: 'College', windowId: 2 },
  senior_high: { label: 'Senior High School', windowId: 3 },
});
export const REQUESTER_TYPES = ['student', 'guardian'];
export const PRIORITIES = ['Regular', 'Senior Citizen', 'PWD', 'Pregnant', 'Other Priority Group'];
export function windowForLevel(level) {
  return LEVELS[level]?.windowId ?? null;
}
