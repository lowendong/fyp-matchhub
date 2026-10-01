import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Field } from './UI.jsx';

export default function CoordinatorProposalDecisionDialog({ projectTitle, reason, onReasonChange, saving, error, canReview, onCancel, onSave }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector('textarea')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  const disabled = saving || !canReview || reason.trim().length < 3;
  return createPortal(<dialog ref={dialogRef} className="applicant-decision-dialog coordinator-proposal-decision-dialog"
    aria-labelledby="coordinator-decision-title" aria-busy={saving}
    onCancel={event => { event.preventDefault(); if (!saving) onCancel(); }}>
    <h2 id="coordinator-decision-title">Reject or request revision</h2>
    <p className="applicant-decision-project">{projectTitle}</p>
    <Field label="Rejection or revision reason"><textarea rows={3} value={reason} disabled={saving}
      onChange={event => onReasonChange(event.target.value)} placeholder="Explain what must change or why the proposal is rejected." /></Field>
    {error && <p className="form-alert error" role="alert">{error}</p>}
    <div className="applicant-decision-footer">
      <button type="button" className="secondary-btn" disabled={saving} onClick={onCancel}>Cancel</button>
      <button type="button" className="secondary-btn" disabled={disabled} onClick={() => onSave('revision')}>Request revision</button>
      <button type="button" className="applicant-decision-confirm reject" disabled={disabled} onClick={() => onSave('rejected')}>{saving ? 'Saving…' : 'Reject'}</button>
    </div>
  </dialog>, document.body);
}
