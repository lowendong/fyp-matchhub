import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const actions = {
  approved: { message: 'Are you sure you want to approve this FYP title?', label: 'Approve' },
  rejected: { message: 'Are you sure you want to reject this FYP title?', label: 'Reject' },
};

export default function CoordinatorProposalDecisionDialog({ projectTitle, decision, saving, error, canReview, onCancel, onSave }) {
  const dialogRef = useRef(null);
  const action = actions[decision];

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector('button')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  const disabled = saving || !canReview;
  return createPortal(<dialog ref={dialogRef} className="applicant-decision-dialog coordinator-proposal-decision-dialog"
    aria-labelledby="coordinator-decision-message" aria-describedby="coordinator-decision-project" aria-busy={saving}
    onCancel={event => { event.preventDefault(); if (!saving) onCancel(); }}>
    <p id="coordinator-decision-message">{action.message}</p>
    <p id="coordinator-decision-project" className="applicant-decision-project">{projectTitle}</p>
    {error && <p className="form-alert error" role="alert">{error}</p>}
    <div className="applicant-decision-footer">
      <button type="button" className="secondary-btn" disabled={saving} onClick={onCancel}>Cancel</button>
      <button type="button" className="applicant-decision-confirm" disabled={disabled} onClick={() => onSave(decision)}>{saving ? 'Saving…' : action.label}</button>
    </div>
  </dialog>, document.body);
}
