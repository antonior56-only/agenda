/**
 * Notifiche Toast leggere e non invasive.
 */
export function showToast(message, type = 'success', durationMs = 3200) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'warning' ? 'toast-warning' : ''}`;
  el.textContent = message;
  root.appendChild(el);

  setTimeout(() => {
    el.remove();
  }, durationMs);
}
