import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { appDialogStore } from '../services/appDialogs.js';

function MessageDialog({ request }) {
  const dialogRef = useRef(null);
  const firstButtonRef = useRef(null);
  const confirmation = request.kind === 'confirm';
  const dismiss = confirmed => appDialogStore.dismiss(request.id, confirmed);
  const messageId = `app-message-${request.id}`;
  const detailsId = `app-message-details-${request.id}`;

  function containFocus(event) {
    if (event.key !== 'Tab') return;
    const buttons = event.currentTarget.querySelectorAll('button:not(:disabled)');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    firstButtonRef.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(<dialog ref={dialogRef} className="applicant-decision-dialog app-message-dialog"
    role="alertdialog" aria-modal="true" aria-labelledby={messageId} aria-describedby={request.details ? detailsId : undefined}
    onKeyDown={containFocus}
    onCancel={event => { event.preventDefault(); dismiss(false); }}>
    <p id={messageId}>{request.message}</p>
    {request.details && <p id={detailsId} className="applicant-decision-project">{request.details}</p>}
    <div className="applicant-decision-footer">
      {confirmation && <button ref={firstButtonRef} type="button" className="secondary-btn" onClick={() => dismiss(false)}>{request.cancelLabel}</button>}
      <button ref={confirmation ? undefined : firstButtonRef} type="button"
        className="applicant-decision-confirm"
        onClick={() => dismiss(true)}>{request.confirmLabel}</button>
    </div>
  </dialog>, document.body);
}

export default function AppDialogs() {
  const location = useLocation();
  const previousRoute = useRef(location.key);
  const request = useSyncExternalStore(appDialogStore.subscribe, appDialogStore.getSnapshot);
  useLayoutEffect(() => {
    if (previousRoute.current !== location.key) {
      previousRoute.current = location.key;
      appDialogStore.cancelAll();
    }
  }, [location.key]);
  return request ? <MessageDialog key={request.id} request={request} /> : null;
}
