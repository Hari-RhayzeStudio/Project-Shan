export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  throw new Error(
    'Web Crypto randomUUID is unavailable. Ensure the PWA is running over HTTPS or localhost.'
  );
}