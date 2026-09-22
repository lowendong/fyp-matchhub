import { useEffect, useState } from 'react';
import { Breadcrumb, Badge, Card, Field, Table } from '../components/UI.jsx';
import { SimilarityMatches } from '../components/TopicSimilarity.jsx';
import { topicReviewApi } from '../services/api.js';

export default function TopicReviewPage() {
  const [data, setData] = useState({ topics: [], screening_available: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);
  const [reason, setReason] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  async function load() {
    setLoading(true);
    try { setData(await topicReviewApi.getReview()); setLoadFailed(false); }
    catch (e) { setError(e.message); setLoadFailed(true); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const selected = data.topics.find(t => t.key === selectedKey);
  const filtered = data.topics.filter(t => `${t.title} ${t.lecturer_name}`.toLowerCase().includes(query.trim().toLowerCase()));
  const review = topic => ({ ...topic, screening_available: data.screening_available && !loadFailed, screening_error: data.screening_error, threshold: data.threshold });
  async function save(topic, decision) {
    setSaving(true); setError(''); setNotice('');
    try {
      await topicReviewApi.reviewProposal(topic.key, { content_hash: topic.content_hash, review_token: topic.review_token, decision,
        reason: decision === 'approved' ? 'Approved after reviewing project scope and similarity matches.' : reason.trim() });
      setSelectedKey(null); setReason(''); await load();
      setNotice(decision === 'approved' ? 'Topic approved and published.' : 'Proposal decision saved.');
    } catch (e) { await load(); setError(e.message); }
    finally { setSaving(false); }
  }
  const canApprove = topic => !loading && !saving && !loadFailed && data.screening_available && topic.review_token
    && topic.title.trim() && topic.description.trim() && topic.expected_outcome.trim();
  return <div className="project-browser-page coordinator-module-page topic-review-page">
    <section className="project-browser-hero compact-project-hero coordinator-module-hero"><div className="project-browser-hero-inner">
      {selected && <button className="secondary-btn back-inline-btn" onClick={() => { setSelectedKey(null); setReason(''); }}>← Back to title list</button>}
      <h1>{selected ? 'Review lecturer proposal' : 'FYP Title Review'}</h1>
      <p>Review lecturer submissions in submission order. Approval publishes a topic immediately.</p><span><Breadcrumb>FYP Coordinator · Title Review</Breadcrumb></span>
    </div></section>
    <section className="project-browser-content coordinator-module-content topic-review-content">
      {error && <div className="form-alert error" role="alert">{error}</div>}
      {notice && <div className="form-alert success" role="status">{notice}</div>}
      {!loading && !data.screening_available && <div className="topic-screening-alert" role="alert"><strong>Similarity screening unavailable</strong><p>{data.screening_error} Refresh to retry. Approval is paused; rejection remains available.</p></div>}
      <div className="topic-review-toolbar"><input aria-label="Search title or lecturer" placeholder="Search title or lecturer…" value={query} onChange={e => setQuery(e.target.value)} />
        <button className="secondary-btn" disabled={loading || saving} onClick={load}>Refresh proposals</button></div>
      {loading && <p role="status">Checking proposals… The first check may take longer while the similarity model loads.</p>}
      {!loading && selected ? <>
        <Card><h2>{selected.title}</h2><p>{selected.lecturer_name}</p><h3>Description</h3><p>{selected.description || 'Not provided'}</p>
          <h3>Expected outcome</h3><p>{selected.expected_outcome || 'Not provided'}</p><SimilarityMatches review={review(selected)} /></Card>
        <Card><Field label="Rejection or revision reason"><textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain what must change or why the proposal is rejected." /></Field>
          <div className="topic-action-row"><button className="ghost-btn" disabled={saving || reason.trim().length < 3} onClick={() => save(selected, 'rejected')}>Reject</button>
            <button className="secondary-btn" disabled={saving || reason.trim().length < 3} onClick={() => save(selected, 'revision')}>Request revision</button>
            <button className="primary-btn" disabled={!canApprove(selected)} onClick={() => save(selected, 'approved')}>Approve & publish</button></div></Card>
      </> : !loading && <Card className="topic-title-list-card"><div className="lecturer-card-heading-row"><div><h2>Pending lecturer proposals</h2><p>Earliest submission first · All matches above {((data.threshold ?? .5) * 100).toFixed(0)}% are shown.</p></div><Badge tone="blue">{data.topics.length} pending</Badge></div>
        {filtered.length ? <Table columns={['Proposed title', 'Lecturer', 'Submitted', 'Action']} rows={filtered} renderRow={topic => <tr key={topic.key} data-topic-key={topic.key}>
          <td><button className="table-link-name" onClick={() => { setSelectedKey(topic.key); setReason(''); }}>{topic.title}</button><SimilarityMatches review={review(topic)} /></td>
          <td>{topic.lecturer_name}</td><td>{topic.submitted_at ? new Date(topic.submitted_at).toLocaleString('en-GB') : 'Not recorded'}</td>
          <td><div className="topic-action-row"><button className="primary-btn small" disabled={!canApprove(topic)} onClick={() => save(topic, 'approved')}>Approve</button>
            <button className="ghost-btn small" disabled={saving} onClick={() => { setSelectedKey(topic.key); setReason(''); }}>Reject / review</button></div></td>
        </tr>} /> : <p className="empty-note">{query ? 'No matching proposals.' : 'No proposals awaiting review.'}</p>}
      </Card>}
    </section>
  </div>;
}
