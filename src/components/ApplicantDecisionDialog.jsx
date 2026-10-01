import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function ApplicantDecisionDialog({ decision, projectTitle, subject = 'application', saving, error, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const approving = decision.action === 'approve';
  const reviewingProposal = subject === 'proposal';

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
      aria-labelledby="applicant-decision-title"
      aria-describedby={reviewingProposal ? 'applicant-decision-project applicant-decision-student' : 'applicant-decision-description'}
      aria-busy={saving}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
    >
      {!reviewingProposal && (
        <div className="applicant-decision-symbol" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d={approving ? 'm5 12 4 4L19 6' : 'm6 6 12 12M18 6 6 18'} /></svg>
        </div>
      )}
      <h2 id="applicant-decision-title">{approving ? 'Approve' : 'Reject'} {reviewingProposal ? 'proposal' : `this ${subject}`}?</h2>
      {!reviewingProposal && (
        <p id="applicant-decision-description">
          Are you sure you want to {approving ? 'approve' : 'reject'} <strong>{decision.student.name}</strong> for this project?
        </p>
      )}
      <div id="applicant-decision-project" className={`applicant-decision-project${reviewingProposal ? ' proposal-decision-project' : ''}`}>
        {reviewingProposal ? <strong>{projectTitle}</strong> : projectTitle}
      </div>
      {reviewingProposal && <p id="applicant-decision-student" className="proposal-decision-student">Student: {decision.student.name}</p>}
      {!reviewingProposal && (
        <p className="applicant-decision-hint">
          {approving ? 'This will confirm the student’s assignment to this project.' : 'This application will be marked as rejected. The student’s other choices will remain available.'}
        </p>
      )}
      {error && <p className="form-alert error" role="alert">{error}</p>}
      <div className="applicant-decision-footer">
        <button ref={cancelRef} type="button" className="secondary-btn" disabled={saving} onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className={`applicant-decision-confirm ${approving ? 'approve' : 'reject'}`}
          disabled={saving}
          onClick={onConfirm}
        >
          {saving ? 'Saving…' : reviewingProposal ? approving ? 'Approve' : 'Reject' : approving ? 'Yes, approve' : 'Yes, reject'}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
