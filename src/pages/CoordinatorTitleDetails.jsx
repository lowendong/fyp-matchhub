import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Card, PageHeader } from '../components/UI.jsx';
import { CompactSimilarityMatches, ProposalPageBack } from '../components/ProposalSimilarity.jsx';
import CoordinatorProposalDecisionDialog from '../components/CoordinatorProposalDecisionDialog.jsx';
import SubmittedTitleDetails from '../components/SubmittedTitleDetails.jsx';
import { topicReviewApi } from '../services/api.js';

export const coordinatorTitlePath = id => `/coordinator/title-review/titles/${encodeURIComponent(id)}`;

export default function CoordinatorTitleDetails({ projectId, onOpenReview }) {
  const location = useLocation();
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [projectId]);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [review, setReview] = useState(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [showDecision, setShowDecision] = useState(location.state?.reviewAction === 'reject');
  const [reason, setReason] = useState('');
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function loadReview(id, isCurrent = () => mounted.current) {
    setReviewLoading(true);
    setReview(null);
    setReviewError('');
    try {
      const result = await topicReviewApi.getReview();
      const topic = result.topics?.find(item => item.key === `lecturer:${id}`);
      if (!isCurrent()) return;
      if (!topic) throw new Error('This proposal is no longer pending. Refresh project details.');
      setReview({ ...topic, screening_available: result.screening_available,
        screening_error: result.screening_error, threshold: result.threshold });
    } catch (failure) {
      if (isCurrent()) setReviewError(failure.message || 'Failed to load similarity review.');
    } finally {
      if (isCurrent()) setReviewLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setProject(null);
    setError('');
    setReview(null);
    setReviewError('');
    topicReviewApi.getSubmittedTitle(projectId)
      .then(result => {
        if (cancelled) return;
        setProject(result);
        if (result.status === 'pending') loadReview(projectId, () => !cancelled);
      })
      .catch(failure => { if (!cancelled) setError(failure.message || 'Failed to load project details.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, retry]);

  async function save(decision) {
    if (!canReview || (decision === 'approved' && !canApprove)) return;
    const id = projectId;
    setSaving(true);
    setReviewError('');
    setNotice('');
    try {
      await topicReviewApi.reviewProposal(review.key, {
        content_hash: review.content_hash, review_token: review.review_token, decision,
        reason: decision === 'approved' ? 'Approved after reviewing project scope and similarity matches.' : reason.trim(),
      });
      if (!mounted.current) return;
      setProject(current => ({ ...current, status: { approved: 'approved', rejected: 'rejected', revision: 'revision_requested' }[decision] }));
      setShowDecision(false);
      setReview(null);
      setNotice(decision === 'approved' ? 'Topic approved and published.' : 'Proposal decision saved.');
    } catch (failure) {
      if (!mounted.current) return;
      await loadReview(id);
      if (mounted.current) setReviewError(failure.message || 'Failed to save proposal decision.');
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const reviewChanged = review && project && ['title', 'description', 'expected_outcome']
    .some(field => (project[field] || '') !== (review[field] || ''));
  const reviewAlert = reviewChanged ? 'The project details changed. Refresh before reviewing.' : reviewError;
  const canReview = !loading && !reviewLoading && !saving && !reviewChanged && Boolean(review?.content_hash);
  const canApprove = canReview && review.screening_available && review.review_token
    && ['title', 'description', 'expected_outcome'].every(field => review[field]?.trim());

  const status = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', revision_requested: 'Revision requested' }[project?.status];
  const returnTo = '/coordinator/title-review';
  return <div className="page-stack lecturer-create-title-page is-submitted-title-view coordinator-title-details-page">
    <PageHeader title={status ? `${status} FYP title` : 'Project details'} description="⌂ FYP Coordinator • View Project Title"
      backAction={<ProposalPageBack to={returnTo} label={location.state?.reviewContext?.selectedKey ? 'Back to similarity review' : 'Back to title review'} />} />
    <Card className="lecturer-create-form-card is-read-only-title">
      {loading ? <p role="status">Loading project details…</p> : error ? <>
        <p className="form-alert error" role="alert">{error}</p>
        <button type="button" className="secondary-btn" onClick={() => setRetry(count => count + 1)}>Try again</button>
      </> : project && <SubmittedTitleDetails allocated={project.allocated_count ?? 0} project={{
        title: project.title, quota: project.quota,
        potentialCollaborator: project.potential_collaborator,
        requiredSkills: project.required_skills, preferredSkills: project.preferred_skills,
        prerequisiteCourses: project.prerequisite_courses, tools: project.tools,
        description: project.description, expectedOutcome: project.expected_outcome,
      }} />}
    </Card>
    {notice && <p className="form-alert success" role="status">{notice}</p>}
    {project?.status === 'pending' && <Card className="ai-review-card own-proposal-similarity-card coordinator-title-similarity-card">
      <h2>Topic similarity review</h2>
      <div className="own-proposal-similarity-row">
        <div className="own-proposal-similarity-links">
          {reviewLoading ? <span role="status">Checking similarity…</span> : review && <>
            <CompactSimilarityMatches review={review} proposalTitle={project.title} proposalId={project.id}
              onOpenCategory={category => onOpenReview(review, category)} />
            {review.screening_available && !review.matches?.length && <span className="empty-note">No similar topics found.</span>}
          </>}
        </div>
        <div className="applicant-decision-actions" aria-busy={saving}>
          <button type="button" className="applicant-decision-btn approve" aria-label="Approve proposal" title="Approve proposal"
            disabled={!canApprove} onClick={() => save('approved')}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
          </button>
          <button type="button" className="applicant-decision-btn reject" aria-label="Reject proposal" title="Reject / review"
            disabled={!canReview} onClick={() => setShowDecision(true)}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>
      </div>
      {reviewAlert && <p className="form-alert error" role="alert">{reviewAlert}</p>}
      {!reviewLoading && (reviewAlert || !review?.screening_available) && <button type="button" className="secondary-btn small"
        disabled={saving} onClick={() => setRetry(count => count + 1)}>Retry screening</button>}
    </Card>}
    {project?.status === 'pending' && showDecision && <CoordinatorProposalDecisionDialog projectTitle={project.title}
      reason={reason} onReasonChange={setReason} saving={saving} canReview={canReview} error={reviewAlert}
      onCancel={() => setShowDecision(false)} onSave={save} />}
  </div>;
}
