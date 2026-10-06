import { useEffect, useState } from 'react';
import { Badge } from './UI.jsx';
import { deadlineWindowStatus, formatMalaysiaTime, ROUND_ACTIVITIES } from '../services/deadlinePolicy.js';

const routineReasons = new Set([
  'The submission cutoff has been reached.',
  'The closing time has been reached.',
  'The opening time has not been reached.',
]);

function getDeadlineReason(policy) {
  return policy.status !== 'Open' && !routineReasons.has(policy.reason) ? policy.reason : '';
}

export function ActivityDeadlineReason({ policy, showReason = true }) {
  const reason = showReason ? getDeadlineReason(policy) : '';
  if (!reason) return null;
  return <InformationNotice>{reason}</InformationNotice>;
}

export function InformationNotice({ children, className = '' }) {
  return (
    <div className={`activity-deadline-reason${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
      <svg className="deadline-reason-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="currentColor" />
        <circle cx="12" cy="7" r="1" fill="white" />
        <path d="M12 11v6" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span>{children}</span>
    </div>
  );
}

export default function ActivityDeadlineNotice({ policy, showStatus = true, showReason = true, deadlineOnly = false }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadlineOnly) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadlineOnly]);
  const status = deadlineOnly ? deadlineWindowStatus(policy, now) : policy.status;
  const tone = status === 'Open' ? 'green' : status === 'Closed' ? 'red' : 'amber';
  const review = policy.activity_id === 'lecturer_ranking_review';
  const showOpening = status === 'Not open yet' || !policy.closes_at;
  const deadline = showOpening ? policy.opens_at : policy.closes_at;
  const timeLabel = showOpening ? 'Opens' : 'Deadline';
  const reason = showReason ? getDeadlineReason(policy) : '';
  const round = ROUND_ACTIVITIES.includes(policy.activity_id) && policy.application_round;
  if (!showStatus && !round && !deadline && !reason) return null;
  return (
    <div className="activity-deadline-notice activity-deadline-hint" role="status" aria-live="polite" aria-label={review ? 'Lecturer decision window' : 'Submission window'}>
      {showStatus && <Badge tone={tone}>{status}</Badge>}
      {round && <span className="deadline-hint-item deadline-hint-round">Round {round}</span>}
      {deadline && <span className="deadline-hint-item deadline-hint-time">{timeLabel} <time dateTime={deadline} title={formatMalaysiaTime(deadline)} aria-label={formatMalaysiaTime(deadline)}>{formatMalaysiaTime(deadline, { compact: true, includeTimezone: false })}</time></span>}
      {reason && <span className="deadline-hint-reason">{reason}</span>}
    </div>
  );
}
