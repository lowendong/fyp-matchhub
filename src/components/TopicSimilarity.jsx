import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ProposalMatchList } from './ProposalSimilarity.jsx';
import { topicReviewApi } from '../services/api.js';

export function SimilarityMatches({ review, student = false, category, onCategoryChange, getMatchLink }) {
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const trigger = useRef(null);
  const close = () => { setSelected(null); trigger.current?.focus(); };
  const threshold = ((review?.threshold ?? .5) * 100).toFixed(0);
  async function open(event, match) {
    event.preventDefault(); trigger.current = event.currentTarget; setLoading(true); setError(''); setSelected(null);
    try { setSelected(await topicReviewApi.getPublished(match.key)); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  return <div className={onCategoryChange ? 'proposal-table-similarity' : 'similarity-matches'}>
    {onCategoryChange ? <ProposalMatchList review={review} category={category}
      renderCategory={(group, count) => <button key={group.key} type="button" aria-current={category === group.key ? 'page' : undefined}
        onClick={() => onCategoryChange(group.key)}>{group.label}<span>{count}</span></button>}
      renderMatch={match => {
        const link = getMatchLink?.(match);
        return link ? <Link className="proposal-match-title" to={link.to} state={link.state}>{match.title}</Link>
          : <button type="button" className="proposal-match-title" onClick={event => open(event, match)}>{match.title}</button>;
      }} />
      : !review?.screening_available ? <p className="similarity-unavailable" role="alert">{review?.screening_error || 'Similarity screening unavailable. Refresh before approval.'}</p>
      : review.matches?.length ? <><strong>Similar approved projects</strong><ul>{review.matches.map(match => <li key={match.key}>
        <a href={`${import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api'}/topic-review/published/${encodeURIComponent(match.key)}`} onClick={event => open(event, match)}>{match.title}</a>
        <span className="similarity-percentage">{(match.score * 100).toFixed(1)}%</span>
        <small>{match.source === 'student' ? 'Approved student project' : 'Published lecturer topic'} · {match.lecturer_name}</small>
      </li>)}</ul></> : <p>No {student ? 'published lecturer topics or approved student projects' : 'published lecturer topics'} exceed {threshold}% similarity.</p>}
    {loading && <p role="status">Loading published project…</p>}
    {error && <p role="alert" className="similarity-unavailable">{error}</p>}
    {selected && <div className="similarity-modal-backdrop" onClick={close}>
      <section role="dialog" aria-modal="true" aria-label="Published project details" className="similarity-modal" tabIndex={-1} ref={el => el?.focus()} onKeyDown={e => { if (e.key === 'Escape') close(); if (e.key === 'Tab') { e.preventDefault(); e.currentTarget.querySelector('button')?.focus(); } }} onClick={e => e.stopPropagation()}>
        <button type="button" className="secondary-btn small" onClick={close}>Close details</button>
        <h2>{selected.title}</h2><p>Supervisor: {selected.lecturer_name}</p>
        <h3>Description</h3><p>{selected.description || 'Not provided'}</p>
        <h3>Expected outcome</h3><p>{selected.expected_outcome || 'Not provided'}</p>
      </section>
    </div>}
  </div>;
}
