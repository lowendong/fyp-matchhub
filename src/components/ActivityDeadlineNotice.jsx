import { Badge } from './UI.jsx';
import { formatMalaysiaTime } from '../services/deadlinePolicy.js';

export default function ActivityDeadlineNotice({ policy, submissionStatus }) {
  const tone = policy.status === 'Open' ? 'green' : policy.status === 'Closed' ? 'red' : 'amber';
  return (
    <div className="activity-deadline-notice" aria-live="polite">
      <div className="deadline-status-line"><strong>Submission window</strong><Badge tone={tone}>{policy.status}</Badge></div>
      {policy.status !== 'Open' && <p>{policy.reason}</p>}
      {(policy.opens_at || policy.closes_at) && (
        <dl className="deadline-times">
          <div><dt>Opens</dt><dd>{formatMalaysiaTime(policy.opens_at)}</dd></div>
          <div><dt>Closes</dt><dd>{formatMalaysiaTime(policy.closes_at)}</dd></div>
        </dl>
      )}
      {submissionStatus && <p className="deadline-submission-status"><strong>Your submission:</strong> {submissionStatus}</p>}
    </div>
  );
}
