import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Breadcrumb, Card, SectionTitle, StatusPill } from './UI.jsx';
import { applicationResult, useApplicationState } from '../services/applicationState.js';
import { formatMalaysiaTime } from '../services/deadlinePolicy.js';
import { getPagePath } from '../routes.js';

export default function ApplicationRoundStatus({ setCurrentPage }) {
  const { state, loading, error } = useApplicationState();
  const [selectedRound, setSelectedRound] = useState(null);
  const rounds = state?.rounds || [];
  const roundNumber = selectedRound || state?.application_round || 1;
  const round = rounds.find(item => item.application_round === roundNumber);
  const rankings = round?.rankings || [];
  const proposals = state?.own_proposals || rounds.flatMap(item => item.proposals || []);
  const result = applicationResult(rankings, []);
  const showRankingResults = rounds.some(item => item.rankings?.length) || !proposals.length;
  const approvedRanking = rounds.flatMap(item => item.rankings || []).find(item => item.review_status === 'Approved');
  const approvedProposal = proposals.find(item => item.status === 'Approved');
  const confirmedProject = state?.confirmed_project || (approvedRanking ? {
    title: approvedRanking.project_title,
    supervisor_name: approvedRanking.supervisor_name,
    fyp_title_id: approvedRanking.fyp_title_id,
  } : approvedProposal ? {
    title: approvedProposal.title,
    supervisor_name: approvedProposal.lecturer_name,
    own_proposal_id: approvedProposal.id,
  } : null);
  const confirmedTitlePath = confirmedProject?.own_proposal_id
    ? getPagePath('ownProposalStatusDetail', 'student', { proposalId: confirmedProject.own_proposal_id })
    : confirmedProject?.fyp_title_id
      ? getPagePath('rankedTitleStatusDetail', 'student', { titleId: confirmedProject.fyp_title_id }) : null;
  const summaryMessage = state?.has_title || state?.can_apply ? '' : state?.reason;
  const showSummary = loading || Boolean(state?.has_title || summaryMessage);

  return (
    <div className="status-page-shell application-round-status-page">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>My FYP Application</h1>
          <span><Breadcrumb>Status • Application Tracking</Breadcrumb></span>
        </div>
      </section>
      <section className="portal-hero-content">
        {error && <div className="form-alert error" role="alert">{error}</div>}
        <Card className="application-status-table-card clean-application-card">
          <div className="application-status-topbar clean-application-topbar">
            <h2>Application results</h2>
            {state?.has_title && <Badge tone="green">Title secured</Badge>}
          </div>
          {showSummary && <div className="application-round-summary">
            {loading ? <p>Loading application results…</p> : state && <>
              {state.has_title && (confirmedProject ? (
                <dl className="secured-project-summary">
                  <div>
                    <dt>Title</dt>
                    <dd>{confirmedTitlePath ? <Link className="secured-project-title" to={confirmedTitlePath}>{confirmedProject.title}</Link> : confirmedProject.title}</dd>
                  </div>
                  <div>
                    <dt>Supervisor</dt>
                    <dd>{confirmedProject.supervisor_name || 'Not available'}</dd>
                  </div>
                </dl>
              ) : <p className="empty-note">Confirmed title details are unavailable.</p>)}
              {summaryMessage && <p>{summaryMessage}</p>}
            </>}
          </div>}
        </Card>
        {!loading && state && showRankingResults && <Card className="application-detail-card">
          <div className="application-pathway-header">
            <SectionTitle title="Pathway 1 · Ranked title" />
            <div className="application-round-toolbar">
              <select aria-label="View application round" value={roundNumber} onChange={event => setSelectedRound(Number(event.target.value))}>
                {[1, 2].map(number => <option key={number} value={number}>Round {number}</option>)}
              </select>
              <Badge tone={result === 'Approved' ? 'green' : result === 'Unsuccessful' ? 'red' : 'amber'}>{result}</Badge>
            </div>
          </div>
          {!rankings.length && <p className="empty-note">No application.</p>}
          {!!rankings.length && <div className="application-detail-table-wrap"><table className="application-detail-table ranked-choice-detail-table">
            <thead><tr><th>Choice</th><th>Title</th><th>Supervisor</th><th>Result</th><th>Decision details</th></tr></thead>
            <tbody>{rankings.map(row => <tr key={row.id}>
              <td>{row.rank_position}</td>
              <td>{row.fyp_title_id ? <Link className="table-link-name proposal-title-normal-link" to={getPagePath('rankedTitleStatusDetail', 'student', { titleId: row.fyp_title_id })}>{row.project_title}</Link> : row.project_title}</td><td>{row.supervisor_name || 'Not available'}</td>
              <td><StatusPill status={row.review_status || 'Pending'} /></td>
              <td>{row.decision_reason || (row.review_status === 'Approved' ? 'Title and supervisor confirmed.' : row.review_status === 'Rejected' ? 'Application rejected by supervisor.' : 'Awaiting decision.')}
                {row.reviewed_at && <small className="application-decision-time">{formatMalaysiaTime(row.reviewed_at, { includeTimezone: false })}</small>}</td>
            </tr>)}</tbody>
          </table></div>}
        </Card>}
        {!!proposals.length && <Card className="application-detail-card">
          <div className="application-pathway-header"><SectionTitle title="Pathway 2 · Propose Own Title" /><Badge tone={applicationResult([], proposals) === 'Approved' ? 'green' : applicationResult([], proposals) === 'Unsuccessful' ? 'red' : 'amber'}>{applicationResult([], proposals)}</Badge></div>
          <div className="application-detail-table-wrap"><table className="application-detail-table own-proposal-detail-table">
            <thead><tr><th>Title</th><th>Supervisor</th><th>Submitted on</th><th>Result</th><th>Decision details</th></tr></thead>
            <tbody>{proposals.map(row => <tr key={row.id}>
              <td><button type="button" className="table-link-name proposal-title-normal-link" onClick={() => setCurrentPage('ownProposalStatusDetail', { proposalId: row.id })}>{row.title}</button></td>
              <td>{row.lecturer_name || 'Not available'}</td><td>{formatMalaysiaTime(row.submitted_at, { includeTimezone: false })}</td>
              <td><StatusPill status={row.status === 'Submitted' ? 'Pending' : row.status} /></td>
              <td>{row.decision_reason || row.lecturer_response || (row.status === 'Approved' ? 'Title and supervisor confirmed.' : row.status === 'Rejected' ? 'Application rejected by supervisor.' : 'Awaiting decision.')}
                {row.reviewed_at && <small className="application-decision-time">{formatMalaysiaTime(row.reviewed_at, { includeTimezone: false })}</small>}</td>
            </tr>)}</tbody>
          </table></div>
        </Card>}
      </section>
    </div>
  );
}
