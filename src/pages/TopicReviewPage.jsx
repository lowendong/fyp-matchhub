import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Breadcrumb, Badge, Card, PageHeader, Table } from '../components/UI.jsx';
import { DepartmentTabs, departmentCategory, projectDepartments } from '../components/DepartmentTabs.jsx';
import { CompactSimilarityMatches, ProposalPageBack } from '../components/ProposalSimilarity.jsx';
import { SimilarityMatches } from '../components/TopicSimilarity.jsx';
import { topicReviewApi } from '../services/api.js';
import { confirmAction } from '../services/appDialogs.js';
import CoordinatorProposalDecisionDialog from '../components/CoordinatorProposalDecisionDialog.jsx';
import CoordinatorTitleDetails, { coordinatorTitlePath } from './CoordinatorTitleDetails.jsx';

function formatDate(value) {
  if (!value) return 'Not recorded';
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

export default function TopicReviewPage({ projectId }) {
  const location = useLocation();
  const navigate = useNavigate();
  const returnContext = location.state?.reviewContext;
  const [data, setData] = useState({ topics: [], approved_topics: [], screening_available: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [selectedDepartment, setSelectedDepartment] = useState(returnContext?.selectedDepartment || 'Software Engineering');
  const departmentInitialized = useRef(Boolean(returnContext));
  const [selectedKey, setSelectedKey] = useState(returnContext?.selectedKey || null);
  const [matchCategory, setMatchCategory] = useState(returnContext?.matchCategory || 'lecturer');
  const [matchReturnTo, setMatchReturnTo] = useState(returnContext?.matchReturnTo || null);
  const [loadFailed, setLoadFailed] = useState(false);
  useLayoutEffect(() => {
    if (!projectId && selectedKey) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [projectId, selectedKey]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await topicReviewApi.getReview();
      setData(result);
      setLoadFailed(false);
      if (!departmentInitialized.current) {
        const departments = [...(result.topics || []), ...(result.approved_topics || [])].map(topic => departmentCategory(topic.department));
        if (departments.length && !departments.includes('Software Engineering')) {
          setSelectedDepartment(projectDepartments.find(department => departments.includes(department)) || 'Department not set');
        }
        departmentInitialized.current = true;
      }
    } catch (e) {
      setError(e.message);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (projectId) return undefined;
    load();
    window.addEventListener('pageDataChanged', load);
    return () => window.removeEventListener('pageDataChanged', load);
  }, [projectId]);
  useEffect(() => {
    if (projectId) return;
    setSelectedKey(returnContext?.selectedKey || null);
    setMatchCategory(returnContext?.matchCategory || 'lecturer');
    setMatchReturnTo(returnContext?.matchReturnTo || null);
    if (returnContext?.selectedDepartment) setSelectedDepartment(returnContext.selectedDepartment);
  }, [projectId, location.key]);

  const topics = data.topics || [];
  const decisionTopic = topics.find(topic => topic.key === confirmation?.key);
  const approvedTopics = data.approved_topics || [];
  const selected = [...topics, ...approvedTopics].find(topic => topic.key === selectedKey);
  const selectedIsApproved = approvedTopics.some(topic => topic.key === selectedKey);
  const pending = topics.filter(topic => departmentCategory(topic.department) === selectedDepartment);
  const approved = approvedTopics.filter(topic => departmentCategory(topic.department) === selectedDepartment);
  const hasUnassigned = [...topics, ...approvedTopics].some(topic => departmentCategory(topic.department) === 'Department not set');
  const review = topic => ({ ...topic, screening_available: data.screening_available && !loadFailed, screening_error: data.screening_error, threshold: data.threshold });
  const openTopic = (topic, category = 'lecturer', returnTo = null) => {
    setSelectedKey(topic.key); setMatchCategory(category); setMatchReturnTo(returnTo); setNotice('');
    if (!projectId) navigate('/coordinator/title-review', { replace: true, state: {
      reviewContext: { selectedKey: topic.key, matchCategory: category, selectedDepartment, matchReturnTo: returnTo },
    } });
  };
  const backToList = () => {
    setSelectedKey(null); setMatchReturnTo(null);
    navigate('/coordinator/title-review', { replace: true, state: { reviewContext: { selectedKey: null, selectedDepartment } } });
  };
  const changeCategory = category => {
    setMatchCategory(category);
    navigate(location.pathname, { replace: true, state: { ...location.state,
      reviewContext: { selectedKey, matchCategory: category, selectedDepartment, matchReturnTo } } });
  };

  async function save(topic, decision) {
    if (!['approved', 'rejected'].includes(decision) || !canReview(topic) || (decision === 'approved' && !canApprove(topic))) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await topicReviewApi.reviewProposal(topic.key, {
        content_hash: topic.content_hash, review_token: topic.review_token, decision,
        reason: decision === 'approved' ? 'Approved after reviewing project scope and similarity matches.' : undefined,
      });
      setConfirmation(null);
      await load();
      setNotice(decision === 'approved' ? 'Topic approved and published.' : 'Proposal decision saved.');
    } catch (e) {
      setConfirmation(null);
      await load();
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteApprovedTitle(topic) {
    const confirmed = await confirmAction('Delete this approved title and return it to the lecturer’s Draft section as Rejected?', {
      details: topic.title, tone: 'danger', confirmLabel: 'Delete',
    });
    if (!confirmed) return;

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await topicReviewApi.deleteApprovedTitle(topic.id);
      setData(current => ({ ...current, approved_topics: current.approved_topics.filter(item => item.id !== topic.id) }));
      await load();
      setNotice(result.message);
    } catch (e) {
      setError(e.message || 'Failed to delete the approved title.');
    } finally {
      setSaving(false);
    }
  }

  const canReview = topic => !loading && !saving && !loadFailed && Boolean(topic.content_hash);
  const canApprove = topic => canReview(topic) && data.screening_available && topic.review_token
    && topic.title.trim() && topic.description.trim() && topic.expected_outcome.trim();

  const detailNavigation = {
    returnTo: '/coordinator/title-review',
    reviewContext: { selectedKey, matchCategory, selectedDepartment, matchReturnTo },
  };

  if (projectId) return <CoordinatorTitleDetails key={projectId} projectId={projectId} onOpenReview={(topic, category) => {
    const returnTo = coordinatorTitlePath(projectId);
    openTopic(topic, category, returnTo);
    navigate('/coordinator/title-review', { state: { returnTo,
      reviewContext: { selectedKey: topic.key, matchCategory: category, selectedDepartment, matchReturnTo: returnTo } } });
  }} />;

  const statusAlerts = <>
      {error && <div className="form-alert error" role="alert">{error}
        {loadFailed && <button type="button" className="secondary-btn small" disabled={loading || saving} onClick={load}>Try again</button>}
      </div>}
      {notice && <div className="form-alert success" role="status">{notice}</div>}
      {!loading && !loadFailed && !data.screening_available && <div className="topic-screening-alert" role="alert">
        <strong>Similarity screening unavailable</strong>
        <p>{data.screening_error} Approval is paused; rejection remains available.</p>
        <button type="button" className="secondary-btn small" disabled={saving} onClick={load}>Retry screening</button>
      </div>}
      {loading && <p role="status">Checking FYP titles...</p>}
    </>;

  if (selected) return <div className="page-stack lecturer-own-proposal-page proposal-similarity-page coordinator-similarity-page">
    <PageHeader title={selectedIsApproved ? 'Approved lecturer proposal' : 'Topic Similarity Review'}
      description="⌂ Topic Similarity Review • Similarity matches"
      backAction={matchReturnTo ? <ProposalPageBack to={matchReturnTo} label="Back to project details" /> : <button type="button" className="secondary-btn back-inline-btn back-only-btn proposal-page-back"
        aria-label="Back to title list" title="Back to title list" onClick={backToList} disabled={saving}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m10 6-6 6 6 6M4 12h16" /></svg>
      </button>} />
    <div className="proposal-similarity-page-grid">
      <Card className="student-profile-review-card proposal-similarity-context-card">
        <h2>Title</h2>
        <Link className="proposal-comparison-title" to={coordinatorTitlePath(selected.id)} state={detailNavigation}
          title="View project title details">{selected.title}</Link>
        {selectedIsApproved && <Badge tone="green">Approved</Badge>}
      </Card>
      {statusAlerts}
      {!selectedIsApproved && <SimilarityMatches key={selected.key} review={review(selected)} category={matchCategory} onCategoryChange={changeCategory}
        getMatchLink={match => match.source !== 'student' ? { to: coordinatorTitlePath(match.key.split(':')[1]), state: detailNavigation } : null} />}
    </div>
  </div>;

  return <div className="project-browser-page coordinator-module-page topic-review-page">
    <section className="project-browser-hero compact-project-hero coordinator-module-hero">
      <div className="project-browser-hero-inner">
        <h1>FYP Title Review</h1>
        <span><Breadcrumb>FYP Title Review · Project List</Breadcrumb></span>
      </div>
    </section>

    <section className="project-browser-content coordinator-module-content topic-review-content">
      <DepartmentTabs selected={selectedDepartment} onChange={setSelectedDepartment} includeUnassigned={hasUnassigned} />
      {statusAlerts}
      {!loading && <>
        <Card className="own-proposal-inbox-card coordinator-proposal-card" role="region" aria-label="Pending">
          <div className="lecturer-card-heading-row"><h2>Pending</h2><Badge tone="blue">{pending.length}</Badge></div>
          <Table columns={['Supervisor', 'Title', 'Submitted on', 'Action']} rows={pending} emptyMessage="No pending FYP titles" renderRow={topic => (
            <tr key={topic.key} data-topic-key={topic.key}>
              <td><span className="student-name-normal">{topic.lecturer_name}</span>{topic.staff_id && <span className="table-subtext">{topic.staff_id}</span>}</td>
              <td>
                <Link className="table-link-name proposal-title-normal-link" title={topic.title} to={coordinatorTitlePath(topic.id)} state={detailNavigation}>{topic.title}</Link>
                <CompactSimilarityMatches review={review(topic)} proposalTitle={topic.title} proposalId={topic.id} onOpenCategory={category => openTopic(topic, category)} />
              </td>
              <td>{formatDate(topic.submitted_at)}</td>
              <td><div className="proposal-action-row">
                <div className="applicant-decision-actions" aria-busy={saving}>
                  <button type="button" className="applicant-decision-btn approve" aria-label={'Approve proposal from ' + topic.lecturer_name}
                    title={canApprove(topic) ? 'Approve proposal' : 'Similarity screening must be available before approval'}
                    disabled={!canApprove(topic)} onClick={() => setConfirmation({ key: topic.key, decision: 'approved' })}>
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
                  </button>
                  <button type="button" className="applicant-decision-btn reject" aria-label={'Reject proposal from ' + topic.lecturer_name}
                    title="Reject proposal" disabled={!canReview(topic)} onClick={() => setConfirmation({ key: topic.key, decision: 'rejected' })}>
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                  </button>
                </div>
                <button type="button" className="row-arrow-btn" aria-label={'View title details for ' + topic.title} onClick={() => openTopic(topic)}>›</button>
              </div></td>
            </tr>
          )} />
        </Card>

        <Card className="approved-own-proposal-card coordinator-proposal-card" role="region" aria-label="Approved">
          <div className="lecturer-card-heading-row"><h2>Approved</h2><Badge tone="green">{approved.length}</Badge></div>
          <Table columns={['Supervisor', 'Title', 'Approved on', 'Action']} rows={approved} emptyMessage="No approved FYP titles" renderRow={topic => (
            <tr key={topic.key} data-approved-topic-key={topic.key}>
              <td><span className="student-name-normal">{topic.lecturer_name}</span>{topic.staff_id && <span className="table-subtext">{topic.staff_id}</span>}</td>
              <td><Link className="table-link-name proposal-title-normal-link" title={topic.title} to={coordinatorTitlePath(topic.id)} state={detailNavigation}>{topic.title}</Link></td>
              <td>{formatDate(topic.approved_at)}</td>
              <td><div className="proposal-action-row">
                <button type="button" className="applicant-decision-btn" aria-label={`Delete approved title ${topic.title}`}
                  title="Delete approved title" disabled={saving || loadFailed} onClick={() => deleteApprovedTitle(topic)}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" /></svg>
                </button>
                <button type="button" className="row-arrow-btn" aria-label={'View title details for ' + topic.title}
                  onClick={() => navigate(coordinatorTitlePath(topic.id), { state: detailNavigation })}>›</button>
              </div></td>
            </tr>
          )} />
        </Card>
      </>}
    </section>
    {decisionTopic && <CoordinatorProposalDecisionDialog projectTitle={decisionTopic.title} decision={confirmation.decision}
      saving={saving} canReview={confirmation.decision === 'approved' ? canApprove(decisionTopic) : canReview(decisionTopic)} error={error}
      onCancel={() => setConfirmation(null)} onSave={() => save(decisionTopic, confirmation.decision)} />}
  </div>;
}
