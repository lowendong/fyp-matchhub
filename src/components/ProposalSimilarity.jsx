import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Card, PageHeader } from './UI.jsx';
import { topicReviewApi } from '../services/api.js';

export const proposalListPath = '/lecturer/student-titles';
export const proposalDetailPath = (id) => `${proposalListPath}/${encodeURIComponent(id)}`;

const categories = [
  { key: 'lecturer', label: 'Lecturer proposed topics' },
  { key: 'student', label: 'Students proposed topics' },
];

function groupMatches(review) {
  return {
    lecturer: (review?.matches || []).filter((match) => match.source !== 'student').sort((a, b) => b.score - a.score),
    student: (review?.matches || []).filter((match) => match.source === 'student').sort((a, b) => b.score - a.score),
  };
}

function matchesPath(proposalId, category, returnTo) {
  return `${proposalDetailPath(proposalId)}/matches/${category}${returnTo === 'list' ? '?from=list' : ''}`;
}

export function ProposalPageBack({ to, label }) {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <Link to={to} className="secondary-btn back-inline-btn back-only-btn proposal-page-back"
      aria-label={label} title={label} onClick={(event) => {
        if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
          && location.state?.returnTo === to && window.history.state?.idx > 0) {
          event.preventDefault();
          navigate(-1);
        }
      }}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m10 6-6 6 6 6M4 12h16" /></svg>
    </Link>
  );
}

export function CompactSimilarityMatches({ review, proposalTitle, proposalId, returnTo = 'details', onOpenCategory }) {
  const location = useLocation();
  if (!review?.screening_available) {
    return <span className="proposal-screening-note" role="alert">{review?.screening_error || 'Similarity screening unavailable.'}</span>;
  }
  const groups = groupMatches(review);
  if (!review.matches?.length) return null;

  return (
    <div className="proposal-similarity-summary">
      {categories.filter((group) => groups[group.key].length).map((group) => (
        onOpenCategory ? <button key={group.key} type="button" className="proposal-similarity-trigger"
          onClick={() => onOpenCategory(group.key)}
          aria-label={`View ${groups[group.key].length} ${group.label.toLowerCase()} similar to ${proposalTitle}`}>
          <span>{group.label} ({groups[group.key].length})</span>
          <strong>{(groups[group.key][0].score * 100).toFixed(1)}%</strong>
        </button> : <Link key={group.key} className="proposal-similarity-trigger"
          to={matchesPath(proposalId, group.key, returnTo)} state={{ returnTo: location.pathname + location.search }}
          aria-label={`View ${groups[group.key].length} ${group.label.toLowerCase()} similar to ${proposalTitle}`}>
          <span>{group.label} ({groups[group.key].length})</span>
          <strong>{(groups[group.key][0].score * 100).toFixed(1)}%</strong>
        </Link>
      ))}
    </div>
  );
}

function ProposalContext({ proposal }) {
  const location = useLocation();
  return (
    <Card className="student-profile-review-card proposal-similarity-context-card">
      <h2>Submitted title</h2>
      <Link className="proposal-comparison-title" to={proposalDetailPath(proposal.id)}
        state={{ returnTo: location.pathname + location.search }} title="View student title details">{proposal.proposedTitle}</Link>
    </Card>
  );
}

export function ProposalMatchList({ review, category, renderCategory, renderMatch }) {
  const groups = groupMatches(review);
  const currentCategory = categories.find((group) => group.key === category);
  return (
    <Card className="student-profile-review-card proposal-match-list-card">
      <h2>Similarity matches</h2>
      <nav className="proposal-match-categories" aria-label="Similarity match categories">
        {categories.map((group) => renderCategory(group, groups[group.key].length))}
      </nav>
      {!currentCategory ? <p className="form-alert error" role="alert">Similarity category not found.</p>
        : !review?.screening_available ? <p className="proposal-screening-note" role="alert">{review?.screening_error || 'Similarity screening unavailable.'}</p>
        : <div className="proposal-match-results">
            <table className="proposal-match-table" aria-label={currentCategory.label}>
              <thead>
                <tr><th scope="col">Project title</th><th scope="col">Lecturer name</th><th scope="col">Similarity (%)</th></tr>
              </thead>
              <tbody>
                {groups[category].length ? groups[category].map((item) => (
                  <tr key={item.key}>
                    <td>{renderMatch(item)}</td>
                    <td className="proposal-match-lecturer">{item.lecturer_name || 'Not available'}</td>
                    <td><span className="proposal-match-score">{(item.score * 100).toFixed(1)}%</span></td>
                  </tr>
                )) : <tr><td colSpan={3} className="empty-note">No matches in this category.</td></tr>}
              </tbody>
            </table>
          </div>}
    </Card>
  );
}

export function ProposalSimilarityPage({ proposal, category, topicKey, returnTo = 'details' }) {
  const location = useLocation();
  const [published, setPublished] = useState(null);
  const [loading, setLoading] = useState(Boolean(topicKey));
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const backPath = topicKey ? matchesPath(proposal.id, category, returnTo)
    : returnTo === 'list' ? proposalListPath : proposalDetailPath(proposal.id);
  const match = (proposal.similarityReview?.matches || []).find((item) => item.key === topicKey);

  useEffect(() => {
    if (!topicKey) return undefined;
    let cancelled = false;
    setLoading(true);
    setPublished(null);
    setError('');
    topicReviewApi.getPublished(topicKey)
      .then((details) => { if (!cancelled) setPublished(details); })
      .catch((failure) => { if (!cancelled) setError(failure.message || 'Failed to load project details.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [topicKey, retry]);

  return (
    <div className="page-stack lecturer-own-proposal-page proposal-similarity-page">
      <PageHeader title={topicKey ? 'Published Project Details' : 'Topic Similarity Review'}
        description={`⌂ Student Title • ${topicKey ? 'Project Details' : 'Similarity Matches'}`}
        backAction={<ProposalPageBack to={backPath} label={topicKey ? 'Back to matches' : returnTo === 'list' ? 'Back to student titles' : 'Back to student title'} />} />

      {topicKey ? (
        <div className="proposal-published-page-grid">
          <Card className="student-profile-review-card proposal-published-details">
            {loading ? <p role="status">Loading published project…</p> : error ? (
              <div className="proposal-project-error">
                <p className="form-alert error" role="alert">{error}</p>
                <button type="button" className="secondary-btn" onClick={() => setRetry((count) => count + 1)}>Try again</button>
              </div>
            ) : published && (
              <>
                <div className="proposal-published-heading">
                  <div>
                    <p className="proposal-project-source">{published.source === 'student' || category === 'student' ? 'Students proposed topic' : 'Lecturer proposed topic'}</p>
                    <h2>{published.title}</h2>
                  </div>
                  {match && <div className="proposal-published-score"><span>Similarity</span><strong>{(match.score * 100).toFixed(1)}%</strong></div>}
                </div>
                <div className="review-info-grid"><div className="full-span"><span>Supervisor</span><strong>{published.lecturer_name || 'Not available'}</strong></div></div>
                <h3>Description</h3>
                <div className="student-review-block"><p>{published.description || 'Not provided'}</p></div>
                <h3>Expected outcome</h3>
                <div className="student-review-block"><p>{published.expected_outcome || 'Not provided'}</p></div>
              </>
            )}
          </Card>
        </div>
      ) : (
        <div className="proposal-similarity-page-grid">
          <ProposalContext proposal={proposal} />
          <ProposalMatchList review={proposal.similarityReview} category={category}
            renderCategory={(group, count) => (
              <Link key={group.key} to={matchesPath(proposal.id, group.key, returnTo)} replace
                state={location.state} aria-current={category === group.key ? 'page' : undefined}>
                {group.label}<span>{count}</span>
              </Link>
            )}
            renderMatch={(item) => (
              <Link className="proposal-match-title" to={`${proposalDetailPath(proposal.id)}/matches/${category}/${encodeURIComponent(item.key)}${returnTo === 'list' ? '?from=list' : ''}`}
                state={{ returnTo: location.pathname + location.search }}>{item.title}</Link>
            )} />
        </div>
      )}
    </div>
  );
}
