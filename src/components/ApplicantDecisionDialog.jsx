import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function ApplicantDecisionDialog({ decision, projectTitle, subject = 'application', saving, error, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const approving = decision.action === 'approve';
  const removing = decision.action === 'remove';
  const reviewingProposal = subject === 'proposal';
  const showProjectTitle = subject !== 'application' || removing;
  const actionLabel = removing ? 'Remove' : approving ? 'Approve' : 'Reject';
  const dialogLabel = removing ? 'Remove assigned student?' : `${actionLabel} ${reviewingProposal ? 'proposal' : `this ${subject}`}?`;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    cancelRef.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialogRef}
      className="applicant-decision-dialog"
      role="alertdialog"
      aria-label={dialogLabel}
      aria-describedby="applicant-decision-description applicant-decision-project"
      aria-busy={saving}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
    >
      <p id="applicant-decision-description">
        {removing ? 'Remove this student from the project?' : reviewingProposal
          ? `${actionLabel} this proposal?`
          : `Are you sure you want to ${approving ? 'approve' : 'reject'} this student's ${subject}?`}
      </p>
      <div id="applicant-decision-project" className={`applicant-decision-project${reviewingProposal ? ' proposal-decision-project' : ''}`}>
        {showProjectTitle && <strong>{projectTitle}</strong>}
        <p id="applicant-decision-student" className="proposal-decision-student">Student: {decision.student.name}</p>
      </div>
      {error && <p className="form-alert error" role="alert">{error}</p>}
      <div className="applicant-decision-footer">
        <button ref={cancelRef} type="button" className="secondary-btn" disabled={saving} onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className={`applicant-decision-confirm ${removing ? 'remove' : approving ? 'approve' : 'reject'}`}
          disabled={saving}
          onClick={onConfirm}
        >
          {saving ? 'Saving…' : removing ? 'Remove' : reviewingProposal ? approving ? 'Approve' : 'Reject' : approving ? 'Approve' : 'Reject'}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
