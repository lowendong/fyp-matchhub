const requests = [];
const listeners = new Set();
let nextId = 1;

function notify() {
  for (const listener of listeners) listener();
}

function enqueue(kind, message, options = {}) {
  return new Promise(resolve => {
    requests.push({
      id: nextId++, kind, message: String(message ?? ''),
      details: options.details ? String(options.details) : '',
      tone: options.tone || (kind === 'confirm' ? 'warning' : 'info'),
      confirmLabel: options.confirmLabel || (kind === 'confirm' ? 'Confirm' : 'OK'),
      cancelLabel: options.cancelLabel || 'Cancel',
      resolve,
    });
    notify();
  });
}

export const showAlert = (message, options) => enqueue('alert', message, options);
export const confirmAction = (message, options) => enqueue('confirm', message, options);

export const appDialogStore = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => requests[0] || null,
  dismiss(id, confirmed = false) {
    if (requests[0]?.id !== id) return;
    const request = requests.shift();
    request.resolve(confirmed);
    notify();
  },
  cancelAll() {
    const pending = requests.splice(0);
    for (const request of pending) request.resolve(false);
    if (pending.length) notify();
  },
};
