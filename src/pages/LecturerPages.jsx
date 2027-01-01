import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Avatar, ProfilePictureViewer, Breadcrumb, Badge, Card, Field, PageHeader, ProgressBar, SectionTitle, StatusPill, Table } from '../components/UI.jsx';
import { CompactSimilarityMatches, ProposalSimilarityPage, ProposalPageBack, proposalDetailPath, proposalListPath } from '../components/ProposalSimilarity.jsx';
import ApplicantDecisionDialog from '../components/ApplicantDecisionDialog.jsx';
import SubmittedTitleDetails from '../components/SubmittedTitleDetails.jsx';
import ActivityDeadlineNotice from '../components/ActivityDeadlineNotice.jsx';
import { livePolicyState, useActivityPolicies } from '../services/deadlinePolicy.js';
import { authStorage, fypTitleApi, lecturerProfileApi, coordinatorProfileApi, applicationApi, academicProjectApi } from '../services/api';
import { startPageVisit } from '../services/pageData.js';
import { showAlert, confirmAction } from '../services/appDialogs.js';
import { focusFirstInvalid, getApiFieldErrors, validateNativeFields } from '../services/formValidation.js';

// Only waiting applicants are scored. An assigned student keeps the score saved at approval.
function AllocationScore({ student, label }) {
  if (student.allocationScore != null) return <ProgressBar value={student.allocationScore} label={label} />;
  if (student.approvedScore != null) return <ProgressBar value={student.approvedScore} label="Score at approval" />;
  return <span aria-label="No current score">–</span>;
}

function useReviewClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function reviewOutcomeLabel(outcome, decisionReason) {
  return outcome === 'Rejected' && [
    'No decision submitted by supervisor before deadline.',
    'Decision deadline passed without a lecturer decision.',
  ].includes(decisionReason)
    ? 'Rejected. Deadline passed'
    : outcome;
}

function ApplicantDocumentCard({ doc, titleId, studentId, proposalId, onOpen }) {
  const [previewUrl, setPreviewUrl] = useState('');
  const fileType = (doc.name.match(/\.([a-z0-9]+)$/i)?.[1] || 'FILE').toUpperCase().slice(0, 5);
  const canPreview = /\.(pdf|png|jpe?g)$/i.test(doc.name);

  useEffect(() => {
    if (!canPreview) return undefined;

    let cancelled = false;
    let objectUrl = '';
    setPreviewUrl('');

    (proposalId
      ? applicationApi.previewOwnProposalDocument(proposalId, doc.id)
      : applicationApi.previewApplicantDocument(titleId, studentId, doc.id))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) URL.revokeObjectURL(objectUrl);
        else setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl('');
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [canPreview, doc.id, doc.name, studentId, titleId, proposalId]);

  return (
    <button
      type="button"
      className="applicant-document-card"
      onClick={() => onOpen(doc)}
      aria-label={`Open ${doc.name}`}
    >
      <span className="applicant-document-preview">
        {previewUrl
          ? <img src={previewUrl} alt={`First page preview of ${doc.name}`} />
          : <span className="applicant-document-placeholder" aria-hidden="true"><span>📄</span>{fileType}</span>}
      </span>
      <span className="applicant-document-filename" title={doc.name}>{doc.name}</span>
    </button>
  );
}

function getSortedProjects(projects) {
  const statusOrder = {
    Approved: 1,
    'Pending Coordinator Review': 2,
  };
  return [...projects].sort((a, b) => (statusOrder[a.status] || 9) - (statusOrder[b.status] || 9));
}

function isDraftTitle(project) {
  return project.status === 'Draft' || project.status === 'Rejected';
}

export { default as LecturerDashboard } from './LecturerDashboard.jsx';

export function LecturerProjects() {
  const { getPolicy, refresh: refreshPolicies } = useActivityPolicies();
  const reviewNow = useReviewClock();
  const refreshedReviewCutoffs = useRef('');
  const titlePolicy = getPolicy('lecturer_title_submission');
  const [mode, setMode] = useState('list');
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedDraft, setSelectedDraft] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [pendingDecision, setPendingDecision] = useState(null);
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [applicantNotice, setApplicantNotice] = useState(null);
  const [backendProjects, setBackendProjects] = useState([]);
  const [isReturningTitle, setIsReturningTitle] = useState(false);
  const draftHeadingRef = useRef(null);
const [backendDrafts, setBackendDrafts] = useState([]);
const [applicants, setApplicants] = useState([]);
const [isLoadingApplicants, setIsLoadingApplicants] = useState(false);
const [applicantSort, setApplicantSort] = useState('action-unassigned-first');

    const emptyTitleForm = {
  title: '',
  requiredSkills: '',
  preferredSkills: '',
  potentialCollaborator: '',
  tools: '',
  prerequisiteCourses: '',
  description: '',
  expectedOutcome: '',
  quota: 1,
};

const [formData, setFormData] = useState(emptyTitleForm);
const [titleFieldErrors, setTitleFieldErrors] = useState({});
const titleFormRef = useRef(null);
const titleFieldLabels = {
  title: 'Project title',
  quota: 'No of Student',
  potentialCollaborator: 'Potential collaborator',
  requiredSkills: 'Required skills',
  preferredSkills: 'Preferred skills',
  prerequisiteCourses: 'Prerequisite courses',
  tools: 'Tools',
  description: 'Project description',
  expectedOutcome: 'Expected outcome',
};

function getTitleFieldError(field, value) {
  if (field === 'quota') {
    const quota = Number(value);
    return Number.isInteger(quota) && quota >= 1 && quota <= 6 ? '' : 'Please select a student quota from 1 to 6.';
  }
  if (String(value ?? '').trim()) return '';
  return field === 'title' ? 'Please enter a project title.' : `${titleFieldLabels[field]} is required.`;
}

function validateTitleForm(submitting = false) {
  const fields = submitting ? Object.keys(titleFieldLabels) : ['title'];
  const errors = {};
  for (const field of fields) {
    const message = getTitleFieldError(field, formData[field]);
    if (message) errors[field] = message;
  }
  setTitleFieldErrors(errors);
  if (Object.keys(errors).length) {
    focusFirstInvalid(titleFormRef);
    return false;
  }
  return true;
}

  function convertBackendTitle(title) {
  const statusMap = {
    draft: 'Draft',
    pending: 'Pending Coordinator Review',
    approved: 'Approved',
    rejected: 'Rejected',
    revision_requested: 'Revision Requested',
  };

  return {
    id: title.id,
    title: title.title,
    status: statusMap[title.status] || title.status,
    allocated: title.allocated_count ?? 0,
    quota: title.quota ?? 1,
    applicants: title.applicant_count ?? 0,
    assignedStudents: title.student_names ?? [],
    submittedAt: title.submitted_at
      ? new Date(title.submitted_at).toLocaleDateString()
      : '-',

    requiredSkills: title.required_skills
      ? title.required_skills.split(',').map((item) => item.trim())
      : [],
    preferredSkills: title.preferred_skills
      ? title.preferred_skills.split(',').map((item) => item.trim())
      : [],
    collaborators: title.potential_collaborator
      ? title.potential_collaborator.split(',').map((item) => item.trim())
      : [],
    tools: title.tools
      ? title.tools.split(',').map((item) => item.trim())
      : [],
    prerequisites: title.prerequisite_courses
      ? title.prerequisite_courses.split(',').map((item) => item.trim())
      : [],
    description: title.description || '',
    outcome: title.expected_outcome || '',
    coordinatorResponse: title.rejection_reason || '',
    lastEdited: title.updated_at
      ? new Date(title.updated_at).toLocaleDateString()
      : '-',
  };
}


async function loadMyLecturerTitles() {
  try {
    const titles = await fypTitleApi.getMyLecturerTitles();

    const convertedTitles = titles.map(convertBackendTitle);

    setBackendProjects(convertedTitles.filter(title => !isDraftTitle(title)));
    setBackendDrafts(convertedTitles.filter(isDraftTitle));
  } catch (error) {
    await showAlert(error.message || 'Failed to load lecturer titles.', { tone: 'error' });
  }
}

useEffect(() => {
  loadMyLecturerTitles();
  window.addEventListener('pageDataChanged', loadMyLecturerTitles);
  return () => window.removeEventListener('pageDataChanged', loadMyLecturerTitles);
}, []);



  const sortedProjects = useMemo(() => getSortedProjects(backendProjects), [backendProjects]);

  function splitTextToList(value) {
  if (!value) return [];

  return String(value)
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitDocuments(value) {
  if (!value) return [];

  return String(value)
    .split('||')
    .map((item) => {
      const [id, ...nameParts] = item.split('::');

      return {
        id: Number(id),
        name: nameParts.join('::').trim(),
      };
    })
    .filter((doc) => doc.id && doc.name);
}

  const currentApplicants = useMemo(() => {
  if (!selectedProject) return [];

  return applicants.map((applicant) => {
    const studentId = applicant.student_id;
    const allocationExplanation = Array.isArray(applicant.allocation_explanation)
      ? applicant.allocation_explanation
      : [];
    const scoreComponents = Array.isArray(applicant.score_components)
      ? applicant.score_components
      : [];

    return {
      id: studentId,
      name: applicant.student_name || '-',
      matricNo: applicant.matric_number || '-',
      cgpa: applicant.cgpa ?? '-',
      email: applicant.student_email || '-',
      choiceNo: applicant.rank_position,
      submittedAt: applicant.submitted_at || null,
      applicationRound: Number(applicant.application_round || 1),
      reviewPolicy: applicant.review_policy,
      unassignPolicy: applicant.unassign_policy,
      allocationId: applicant.project_allocation_id,
      decisionReason: applicant.decision_reason || '',

      skills: splitTextToList(applicant.technical_skills),
      tools: splitTextToList(applicant.tools_proficiency),
      courses: splitTextToList(applicant.completed_courses),
      projectExperience: applicant.project_experience || '',
      documents: splitDocuments(applicant.uploaded_documents),

      allocationScore: applicant.allocation_score ?? null,
      approvedScore: applicant.approved_score ?? null,
      suitability: applicant.suitability_score ?? 0,
      gaConfidence: applicant.ga_selection_confidence ?? 0,
      choiceMargin: applicant.choice_margin ?? 0,
      titleApplicantRank: applicant.title_applicant_rank,
      titleApplicantCount: applicant.title_applicant_count ?? 0,
      comparisonSummary: applicant.comparison_summary || '',
      scoreComponents,
      isAllocated: Boolean(applicant.is_allocated),
      isAllocatedElsewhere: Boolean(applicant.is_allocated_elsewhere),
      status: applicant.is_allocated
        ? 'Assigned'
        : applicant.is_allocated_elsewhere
          ? 'Assigned to another project'
          : applicant.review_status === 'Rejected'
            ? 'Rejected'
            : applicant.review_status === 'Approved' ? 'Approved' : 'Ranked Applicant',

      profileSummary:
        applicant.ai_summary ||
        `${applicant.student_name || 'This student'} selected this title as Choice ${applicant.rank_position}.`,

      interests: [],

      aiReasons: allocationExplanation.length > 0
        ? allocationExplanation
        : [
            `The student selected this title as Choice ${applicant.rank_position}.`,
            applicant.technical_skills
              ? `Technical skills: ${applicant.technical_skills}.`
              : 'No technical skills provided.',
            applicant.tools_proficiency
              ? `Tools: ${applicant.tools_proficiency}.`
              : 'No tools information provided.',
          ],

      aiRisks: 'Lecturer should review the student profile before approval.',
    };
  });
}, [selectedProject, applicants]);

  useEffect(() => {
    setSelectedStudent((previous) => previous
      ? currentApplicants.find((student) => student.id === previous.id && student.applicationRound === previous.applicationRound) || previous
      : previous);
  }, [currentApplicants]);

  const expiredReviewKey = currentApplicants
    .filter((student) => student.status === 'Ranked Applicant' && (
      (student.reviewPolicy?.closes_at && reviewNow >= Date.parse(student.reviewPolicy.closes_at))
      || (student.reviewPolicy?.status === 'Not open yet' && student.reviewPolicy.opens_at && reviewNow >= Date.parse(student.reviewPolicy.opens_at))
    ))
    .map((student) => `${selectedProject?.id}:${student.id}:${student.applicationRound}:${student.reviewPolicy.status}:${student.reviewPolicy.closes_at}`).join('|');
  useEffect(() => {
    if (!expiredReviewKey || refreshedReviewCutoffs.current === expiredReviewKey || !selectedProject) return;
    refreshedReviewCutoffs.current = expiredReviewKey;
    loadApplicants(selectedProject.id);
  }, [expiredReviewKey, selectedProject?.id]);
  const sortedApplicants = useMemo(() => {
    const compareNumber = (leftValue, rightValue, direction) => {
      const left = Number(leftValue);
      const right = Number(rightValue);
      const leftIsValid = Number.isFinite(left);
      const rightIsValid = Number.isFinite(right);

      if (!leftIsValid && !rightIsValid) return 0;
      if (!leftIsValid) return 1;
      if (!rightIsValid) return -1;
      return direction === 'asc' ? left - right : right - left;
    };

    const compareDate = (leftValue, rightValue, direction) => {
      const left = Date.parse(leftValue || '');
      const right = Date.parse(rightValue || '');
      const leftIsValid = Number.isFinite(left);
      const rightIsValid = Number.isFinite(right);

      if (!leftIsValid && !rightIsValid) return 0;
      if (!leftIsValid) return 1;
      if (!rightIsValid) return -1;
      return direction === 'asc' ? left - right : right - left;
    };

    return [...currentApplicants].sort((left, right) => {
      let result = 0;

      switch (applicantSort) {
        case 'action-unassigned-first':
        case 'action-assigned-first': {
          const assignedFirst = applicantSort === 'action-assigned-first';
          const actionPriority = (student) => {
            if (student.isAllocatedElsewhere) return 3;
            if (student.status === 'Rejected') return 2;
            if (student.isAllocated) return assignedFirst ? 0 : 1;
            return assignedFirst ? 1 : 0;
          };
          result = actionPriority(left) - actionPriority(right);
          break;
        }
        case 'submitted-newest':
          result = compareDate(left.submittedAt, right.submittedAt, 'desc');
          break;
        case 'choice-first':
          result = compareNumber(left.choiceNo, right.choiceNo, 'asc');
          break;
        case 'choice-last':
          result = compareNumber(left.choiceNo, right.choiceNo, 'desc');
          break;
        case 'allocation-highest':
          result = compareNumber(left.allocationScore ?? NaN, right.allocationScore ?? NaN, 'desc');
          break;
        case 'allocation-lowest':
          result = compareNumber(left.allocationScore ?? NaN, right.allocationScore ?? NaN, 'asc');
          break;
        case 'cgpa-highest':
          result = compareNumber(left.cgpa, right.cgpa, 'desc');
          break;
        case 'cgpa-lowest':
          result = compareNumber(left.cgpa, right.cgpa, 'asc');
          break;
        case 'submitted-oldest':
        default:
          result = compareDate(left.submittedAt, right.submittedAt, 'asc');
          break;
      }

      return result || left.name.localeCompare(right.name);
    });
  }, [currentApplicants, applicantSort]);

  function renderApplicantSortHeader(label, primaryMode, secondaryMode, primaryArrow, secondaryArrow) {
    const isPrimary = applicantSort === primaryMode;
    const isSecondary = applicantSort === secondaryMode;
    const isActive = isPrimary || isSecondary;

    return (
      <button
        type="button"
        className={`applicant-column-sort${isActive ? ' is-active' : ''}`}
        aria-label={`Sort applicants by ${label}`}
        onClick={() => setApplicantSort(isPrimary ? secondaryMode : primaryMode)}
      >
        <span>{label}</span>
        <span className="applicant-column-sort-arrow" aria-hidden="true">
          {isPrimary ? primaryArrow : isSecondary ? secondaryArrow : '↕'}
        </span>
      </button>
    );
  }

  const selectedForProject = useMemo(() => {
    if (!selectedProject) return [];
    return [...new Map(currentApplicants.filter((student) => student.isAllocated).map((student) => [student.id, student])).values()];
  }, [currentApplicants, selectedProject]);
  const remainingApplicants = sortedApplicants.filter((student) => !student.isAllocated);

  const isQuotaFull = selectedProject ? selectedForProject.length >= selectedProject.quota : false;

  function getProjectStatusLabel(status) {
    return status === 'Pending Coordinator Review' ? 'Pending' : status;
  }

  async function loadApplicants(titleId) {
  setIsLoadingApplicants(true);

  try {
    const data = await applicationApi.getLecturerTitleApplicants(titleId);
    setApplicants(data);
  } catch (error) {
    console.error('Failed to load applicants:', error);
    setApplicants([]);
    setApplicantNotice({ type: 'error', text: error.message || 'Failed to load applicants. Please reopen this project to retry.' });
  } finally {
    setIsLoadingApplicants(false);
  }
}

  function openApplicants(project) {
  if (project.status !== 'Approved') return;

  setSelectedProject(project);
  setSelectedDraft(null);
  setSelectedStudent(null);
  setApplicantNotice(null);
  setPendingDecision(null);
  setApplicants([]);
  setMode('applicants');

  startPageVisit();
  loadApplicants(project.id);
}

  useEffect(() => {
    const titleId = mode === 'applicants' && selectedProject?.id;
    if (!titleId) return undefined;
    let active = true;
    function refreshApplicants() {
      applicationApi.getLecturerTitleApplicants(titleId)
        .then((data) => { if (active) setApplicants(data); })
        .catch(() => { /* Keep the current list if a background refresh fails. */ });
    }
    window.addEventListener('pageDataChanged', refreshApplicants);
    return () => { active = false; window.removeEventListener('pageDataChanged', refreshApplicants); };
  }, [mode, selectedProject?.id]);

  function openProjectDetail(project) {
  fillFormFromProject(project);

  setSelectedProject(project);
  setSelectedDraft(null);
  setSelectedStudent(null);
  setMode('projectDetail');
}

  function fillFormFromProject(project) {
  setTitleFieldErrors({});
  setFormData({
    title: project.title || '',
    requiredSkills: Array.isArray(project.requiredSkills)
      ? project.requiredSkills.join(', ')
      : project.requiredSkills || '',
    preferredSkills: Array.isArray(project.preferredSkills)
      ? project.preferredSkills.join(', ')
      : project.preferredSkills || '',
    potentialCollaborator: Array.isArray(project.collaborators)
      ? project.collaborators.join(', ')
      : project.potentialCollaborator || '',
    tools: Array.isArray(project.tools)
      ? project.tools.join(', ')
      : project.tools || '',
    prerequisiteCourses: Array.isArray(project.prerequisites)
      ? project.prerequisites.join(', ')
      : project.prerequisiteCourses || '',
    description: project.description || '',
    expectedOutcome: project.outcome || project.expectedOutcome || '',
    quota: project.quota || 1,
  });
}

  function openDraft(project) {
  fillFormFromProject(project);

  setSelectedDraft(project);
  setSelectedProject(null);
  setSelectedStudent(null);
  setMode('editDraft');
}

  function backToProjectList() {
    setSelectedProject(null);
    setSelectedDraft(null);
    setSelectedStudent(null);
    setMode('list');
  }

  function backToApplicants() {
    setSelectedStudent(null);
    setMode('applicants');
  }

  function requestStudentDecision(student, action) {
    const removing = action === 'remove';
    if (!selectedProject || student.status !== (removing ? 'Assigned' : 'Ranked Applicant')) return;
    if (!livePolicyState(removing ? student.unassignPolicy : student.reviewPolicy).can_submit) return;
    if (action === 'approve' && isQuotaFull) return;
    setDecisionError('');
    setPendingDecision({ student, action });
  }

  async function confirmStudentDecision() {
    if (!selectedProject || !pendingDecision || isSavingDecision) return;
    const { student, action } = pendingDecision;
    const removing = action === 'remove';
    const currentStudent = currentApplicants.find((item) => item.id === student.id && item.applicationRound === student.applicationRound);
    if (!currentStudent || currentStudent.status !== (removing ? 'Assigned' : 'Ranked Applicant')
      || !livePolicyState(removing ? currentStudent.unassignPolicy : currentStudent.reviewPolicy).can_submit) {
      setDecisionError('This application is no longer open for a lecturer decision. Close this dialog to view its latest status.');
      await loadApplicants(selectedProject.id);
      return;
    }
    const titleId = selectedProject.id;
    setIsSavingDecision(true);
    setDecisionError('');

    try {
      if (removing) {
        await applicationApi.removeRankedTitleStudent(titleId, student.id, student.applicationRound, student.allocationId);
      } else if (action === 'approve') {
        await applicationApi.approveRankedTitleStudent(titleId, student.id, student.applicationRound);
      } else {
        await applicationApi.rejectRankedTitleStudent(titleId, student.id, student.applicationRound);
      }
      setPendingDecision(null);
      setApplicantNotice(null);
      await Promise.all([
        loadApplicants(titleId),
        loadMyLecturerTitles(),
      ]);
    } catch (error) {
      setDecisionError(error.message || `Failed to ${action} this application. Please try again.`);
    } finally {
      setIsSavingDecision(false);
    }
  }

  function renderApplicantActions(student, showLabels = false) {
    if (student.status === 'Assigned' && student.isAllocated) {
      const policy = livePolicyState(student.unassignPolicy, reviewNow);
      return (
        <div className={`applicant-decision-actions${showLabels ? ' with-labels' : ''}`}>
          {showLabels ? <Badge tone="green">Assigned</Badge> : <span className="applicant-action-status">Assigned</span>}
          <button
            type="button"
            className="applicant-decision-btn delete-title-icon-btn remove"
            aria-label={`Remove ${student.name} from this title`}
            title={policy.can_submit ? `Remove ${student.name} from this title` : policy.reason}
            disabled={isSavingDecision || !policy.can_submit}
            onClick={() => requestStudentDecision(student, 'remove')}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
            </svg>
            {showLabels && <span>Remove student</span>}
          </button>
        </div>
      );
    }
    const unavailable = student.status !== 'Ranked Applicant';
    if (unavailable) {
      if (showLabels) {
        return <Badge tone={student.status === 'Rejected' ? 'red' : student.isAllocated ? 'green' : 'blue'}>{reviewOutcomeLabel(student.status, student.decisionReason)}</Badge>;
      }
      return <span className="applicant-action-status">{reviewOutcomeLabel(student.status, student.decisionReason)}</span>;
    }
    const reviewPolicy = livePolicyState(student.reviewPolicy, reviewNow);
    const reason = !reviewPolicy.can_submit ? reviewPolicy.reason : isQuotaFull ? 'Project quota is full' : '';
    return (
      <div className={`applicant-decision-actions${showLabels ? ' with-labels' : ''}`}>
        <button
          type="button"
          className="applicant-decision-btn approve"
          aria-label={`Approve ${student.name}`}
          title={reason || `Approve ${student.name}`}
          disabled={isQuotaFull || isSavingDecision || !reviewPolicy.can_submit}
          onClick={() => requestStudentDecision(student, 'approve')}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
          {showLabels && <span>Approve</span>}
        </button>
        <button
          type="button"
          className="applicant-decision-btn reject"
          aria-label={`Reject ${student.name}`}
          title={!reviewPolicy.can_submit ? reviewPolicy.reason : `Reject ${student.name}`}
          disabled={isSavingDecision || !reviewPolicy.can_submit}
          onClick={() => requestStudentDecision(student, 'reject')}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          {showLabels && <span>Reject</span>}
        </button>
      </div>
    );
  }

  function renderApplicantRow(student) {
    const assigned = student.isAllocated || student.isAllocatedElsewhere;
    return (
      <tr key={`${student.id}-${student.applicationRound}`} className={student.status === 'Rejected' ? 'rejected-applicant-row' : assigned ? 'assigned-applicant-row' : ''}>
        <td>
          <button type="button" className="table-link-name applicant-name-normal-link" onClick={() => setSelectedStudent(student)}>
            {student.name}
          </button>
        </td>
        <td><span className="choice-normal-text">Choice {student.choiceNo}</span></td>
        <td>{student.cgpa}</td>
        <td className="applicant-allocation-cell"><AllocationScore student={student} /></td>
        <td>{renderApplicantActions(student)}</td>
        <td className="applicant-row-arrow-cell">
          <button
            type="button"
            className="row-arrow-btn applicant-review-arrow"
            aria-label={`Review ${student.name}`}
            onClick={() => setSelectedStudent(student)}
          >
            ›
          </button>
        </td>
      </tr>
    );
  }

  function renderDecisionDialog() {
    return pendingDecision && (
      <ApplicantDecisionDialog
        decision={pendingDecision}
        projectTitle={selectedProject.title}
        saving={isSavingDecision}
        error={decisionError}
        onCancel={() => setPendingDecision(null)}
        onConfirm={confirmStudentDecision}
      />
    );
  }

    function updateFormData(field, value) {
    setFormData((current) => ({
      ...current,
      [field]: value,
    }));
    setTitleFieldErrors(current => {
      if (!current[field]) return current;
      const next = { ...current };
      const message = getTitleFieldError(field, value);
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  function showTitleFieldErrors(error) {
    const fields = getApiFieldErrors(error, {
      title: 'title', quota: 'quota', required_skills: 'requiredSkills', preferred_skills: 'preferredSkills',
      potential_collaborator: 'potentialCollaborator', tools: 'tools', prerequisite_courses: 'prerequisiteCourses',
      description: 'description', expected_outcome: 'expectedOutcome',
    });
    if (!Object.keys(fields).length) return false;
    setTitleFieldErrors(fields);
    focusFirstInvalid(titleFormRef);
    return true;
  }

    async function handleSubmitForReview() {
  if (!validateTitleForm(true)) return;
  if (!titlePolicy.can_submit) {
    await showAlert(titlePolicy.reason, { tone: 'warning' });
    return;
  }
  const cleanTitle = formData.title.trim();

  try {
    const payload = {
      title: cleanTitle,
      required_skills: formData.requiredSkills,
      preferred_skills: formData.preferredSkills,
      potential_collaborator: formData.potentialCollaborator,
      tools: formData.tools,
      prerequisite_courses: formData.prerequisiteCourses,
      description: formData.description,
      expected_outcome: formData.expectedOutcome,
      quota: Number(formData.quota || 1),
      submit: true,
    };

    if (mode === 'editDraft' && selectedDraft?.id) {
      await fypTitleApi.updateLecturerTitle(selectedDraft.id, payload);
    } else if (mode === 'projectDetail' && selectedProject?.id) {
      await fypTitleApi.updateLecturerTitle(selectedProject.id, payload);
    } else {
      await fypTitleApi.createLecturerTitle(payload);
    }

    await showAlert('Submitted successfully', { tone: 'success' });
    await loadMyLecturerTitles();
    setMode('list');
  } catch (error) {
    if (!showTitleFieldErrors(error)) await showAlert(error.message || 'Failed to submit title.', { tone: 'error' });
    await refreshPolicies();
  }
}

  async function handleSaveDraft() {
  if (!validateTitleForm()) return;
  try {
    const payload = {
      title: formData.title,
      required_skills: formData.requiredSkills,
      preferred_skills: formData.preferredSkills,
      potential_collaborator: formData.potentialCollaborator,
      tools: formData.tools,
      prerequisite_courses: formData.prerequisiteCourses,
      description: formData.description,
      expected_outcome: formData.expectedOutcome,
      quota: Number(formData.quota || 1),
      submit: false,
    };

    if (mode === 'editDraft' && selectedDraft?.id) {
      await fypTitleApi.updateLecturerTitle(selectedDraft.id, payload);
      await showAlert('Draft updated successfully.', { tone: 'success' });
    } else if (mode === 'projectDetail' && selectedProject?.id) {
      await fypTitleApi.updateLecturerTitle(selectedProject.id, payload);
      await showAlert('Changes saved. Submit the revised title for coordinator review when ready.', { tone: 'success' });
    } else {
      await fypTitleApi.createLecturerTitle(payload);
      await showAlert('FYP title saved as draft.', { tone: 'success' });
    }

    await loadMyLecturerTitles();
    setMode('list');
  } catch (error) {
    if (!showTitleFieldErrors(error)) await showAlert(error.message || 'Failed to save draft.', { tone: 'error' });
  }
}


async function handleReturnTitleToDraft(project) {
  if (isReturningTitle || !titlePolicy.can_submit) return;
  const confirmed = await confirmAction('Withdraw this submitted FYP title?', { details: project.title, confirmLabel: 'Yes' });
  if (!confirmed) return;

  setIsReturningTitle(true);
  try {
    const draft = convertBackendTitle(await fypTitleApi.returnLecturerTitleToDraft(project.id));
    setBackendProjects(current => current.filter(title => title.id !== draft.id));
    setBackendDrafts(current => [draft, ...current.filter(title => title.id !== draft.id)]);
    await showAlert('Withdrawn successfully', { tone: 'success' });
    draftHeadingRef.current?.focus();
  } catch (error) {
    await showAlert(error.message || 'Failed to withdraw title.', { tone: 'error' });
    await loadMyLecturerTitles();
    await refreshPolicies();
  } finally {
    setIsReturningTitle(false);
  }
}

async function handleDeleteTitle(project) {
  if (!isDraftTitle(project) && !titlePolicy.can_submit) { await showAlert(titlePolicy.reason, { tone: 'warning' }); return; }
  if (project.status === 'Approved') {
    await showAlert('Approved title cannot be deleted.', { tone: 'warning' });
    return;
  }

  const confirmed = await confirmAction('Are you sure you want to delete this FYP title?', { details: project.title, tone: 'danger', confirmLabel: 'Delete' });

  if (!confirmed) {
    return;
  }

  try {
    await fypTitleApi.deleteLecturerTitle(project.id);
    await loadMyLecturerTitles();
    await showAlert('FYP title deleted successfully.', { tone: 'success' });
  } catch (error) {
    await showAlert(error.message || 'Failed to delete FYP title.', { tone: 'error' });
  }
}

async function handleViewApplicantDocument(doc) {
  if (!selectedProject || !selectedStudent) return;

  try {
    const blob = await applicationApi.viewApplicantDocument(
      selectedProject.id,
      selectedStudent.id,
      doc.id
    );

    const fileUrl = URL.createObjectURL(blob);
    window.open(fileUrl, '_blank', 'noopener,noreferrer');

    setTimeout(() => {
      URL.revokeObjectURL(fileUrl);
    }, 60000);
  } catch (error) {
    await showAlert(error.message || 'Failed to open document.', { tone: 'error' });
  }
}

  function renderTitleForm({ isDraft = false, draft = null } = {}) {
    const source = selectedProject || draft || {};
    const isSubmittedView = mode === 'projectDetail';
    const title = isDraft
      ? 'Edit draft FYP title'
      : isSubmittedView
        ? `${getProjectStatusLabel(source.status)} FYP title`
        : 'Create New FYP Title';
    const headerTrail = isDraft
      ? '⌂ FYP Project • Edit Draft'
      : isSubmittedView
        ? '⌂ FYP Project • View Project Title'
        : '⌂ FYP Project • Create New FYP Title';

    const defaultAllocated = source.allocated || 0;
    const primaryLabel = 'Submit';

    const showFormButtons = mode === 'create' || mode === 'editDraft';

    return (
      <div ref={titleFormRef} className={`page-stack lecturer-create-title-page${isSubmittedView ? ' is-submitted-title-view' : ''}`}>
        <PageHeader
          title={title}
          description={headerTrail}
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToProjectList}>←</button>}
        />

        {!isSubmittedView && Object.keys(titleFieldErrors).length > 0 && (
          <div className="form-alert error" role="alert">Complete the highlighted required fields (*).</div>
        )}

        <Card className={`lecturer-create-form-card${isSubmittedView ? ' is-read-only-title' : ''}`}>
          {source.coordinatorResponse && <p className="form-alert">Coordinator: {source.coordinatorResponse}</p>}
          {isSubmittedView ? (
            <SubmittedTitleDetails project={formData} allocated={defaultAllocated} />
          ) : (
            <>
          <div className="form-grid">
            <Field label="Project title" required className="field-span-2" error={titleFieldErrors.title}>
              <input
                value={formData.title}
                minLength={1}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('title', event.target.value)}
              />
            </Field>
            <Field label="No of Student" required error={titleFieldErrors.quota}>
              <div className="student-count-input">
                <strong className="student-count-current">{defaultAllocated}</strong>
                <span>/</span>
                <select
  value={String(formData.quota)}
  disabled={isSubmittedView}
  onChange={(event) => updateFormData('quota', event.target.value)}
>
                  {[1, 2, 3, 4, 5, 6].map((value) => (
                    <option key={value} value={String(value)}>{value}</option>
                  ))}
                </select>
              </div>
            </Field>
            <Field label="Potential collaborator" required error={titleFieldErrors.potentialCollaborator}>
              <input
                value={formData.potentialCollaborator}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('potentialCollaborator', event.target.value)}
              />
            </Field>
            <Field label="Required skills" required error={titleFieldErrors.requiredSkills}>
              <input
                placeholder="e.g. Web Development, Database Design"
                value={formData.requiredSkills}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('requiredSkills', event.target.value)}
              />
            </Field>
            <Field label="Preferred skills" required error={titleFieldErrors.preferredSkills}>
              <input
                placeholder="e.g. Machine Learning, UI/UX Design"
                value={formData.preferredSkills}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('preferredSkills', event.target.value)}
              />
            </Field>
            <Field label="Prerequisite courses" required error={titleFieldErrors.prerequisiteCourses}>
              <input
                placeholder="e.g. Software Modelling, Mobile Application Development"
                value={formData.prerequisiteCourses}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('prerequisiteCourses', event.target.value)}
              />
            </Field>
            <Field label="Tools" required error={titleFieldErrors.tools}>
              <input
                placeholder="e.g. FastAPI, MySQL, Scikit-learn"
                value={formData.tools}
                readOnly={isSubmittedView}
                onChange={(event) => updateFormData('tools', event.target.value)}
              />
            </Field>
          </div>
          <Field label="Project description" required error={titleFieldErrors.description}>
  <textarea
    rows="5"
    value={formData.description}
    readOnly={isSubmittedView}
    onChange={(event) => updateFormData('description', event.target.value)}
  />
</Field>
         <Field label="Expected outcome" required error={titleFieldErrors.expectedOutcome}>
  <textarea
    rows="4"
    value={formData.expectedOutcome}
    readOnly={isSubmittedView}
    onChange={(event) => updateFormData('expectedOutcome', event.target.value)}
  />
</Field>
          {showFormButtons && (
  <div className="lecturer-title-form-footer">
  <div className="sticky-actions align-right">
    <button
      type="button"
      className="secondary-btn"
      onClick={handleSaveDraft}
    >
      {mode === 'projectDetail' ? 'Save changes' : 'Save Draft'}
    </button>

    <button
      type="button"
      className="primary-btn"
      disabled={!titlePolicy.can_submit}
      onClick={handleSubmitForReview}
    >
      {primaryLabel}
    </button>
  </div>
  </div>
)}
            </>
          )}
        </Card>
      </div>
    );
  }

  if (mode === 'create') return renderTitleForm();
  if (mode === 'editDraft') return renderTitleForm({ isDraft: true, draft: selectedDraft });
  if (mode === 'projectDetail' && selectedProject) return renderTitleForm();

  if (selectedStudent && selectedProject) {
    return (
      <div className="page-stack lecturer-review-page">
        <PageHeader
          eyebrow="Student Application Review"
          title="Student Profile"
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToApplicants}>←</button>}
        />

        <Card className="student-project-title-card">
          <span>Project title</span>
          <h2>{selectedProject.title}</h2>
        </Card>
        {applicantNotice && <p className={`form-alert ${applicantNotice.type}`} role={applicantNotice.type === 'error' ? 'alert' : 'status'}>{applicantNotice.text}</p>}

        <div className="lecturer-student-detail-grid">
          <Card className="student-profile-review-card">
            <div className="student-review-header">
              <div className="student-review-avatar">{selectedStudent.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div>
              <div className="student-review-identity">
                <h2>{selectedStudent.name}</h2>
                <span>{selectedStudent.email}</span>
                <p>{selectedStudent.matricNo} • CGPA {selectedStudent.cgpa}</p>
              </div>
            </div>

            <div className="student-review-block">
              <strong>Technical skills</strong>
              <div className="tag-row compact-tags">{selectedStudent.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
            </div>
            <div className="student-review-block">
  <strong>Tools proficiency</strong>
  <div className="tag-row compact-tags">
    {selectedStudent.tools && selectedStudent.tools.length > 0
      ? selectedStudent.tools.map((tool) => <span key={tool}>{tool}</span>)
      : <span>-</span>}
  </div>
</div>
            <div className="student-review-block">
              <strong>Completed courses</strong>
              <ul>{selectedStudent.courses.map((course) => <li key={course}>{course}</li>)}</ul>
            </div>
            <div className="student-review-block">
              <strong>Previous projects, internship tasks, or research experience</strong>
              <p>{selectedStudent.projectExperience || '-'}</p>
            </div>
            <div className="student-review-block">
  <strong>Uploaded documents</strong>
  <div className="student-doc-chip-list applicant-document-list">
    {selectedStudent.documents && selectedStudent.documents.length > 0
  ? selectedStudent.documents.map((doc) => (
      <ApplicantDocumentCard
        key={doc.id}
        doc={doc}
        titleId={selectedProject.id}
        studentId={selectedStudent.id}
        onOpen={handleViewApplicantDocument}
      />
    ))
  : <span>-</span>}
  </div>
</div>
          </Card>

          <Card className="ai-review-card">
            <div className="ai-review-top">
              <div className="ai-review-score-summary">
                <AllocationScore student={selectedStudent} label="Allocation score" />
              </div>
            </div>

            <div className="allocation-score-meta">
              <div>
                <span>Applicant rank</span>
                <strong>
                  {selectedStudent.titleApplicantRank && selectedStudent.titleApplicantCount
                    ? `${selectedStudent.titleApplicantRank}/${selectedStudent.titleApplicantCount}`
                    : '-'}
                </strong>
              </div>
              <div>
                <span>GA confidence</span>
                <strong>{selectedStudent.gaConfidence}%</strong>
              </div>
              <div>
                <span>Student choice</span>
                <strong>Choice {selectedStudent.choiceNo} ({selectedStudent.choiceMargin} points)</strong>
              </div>
            </div>

            <div className="allocation-analysis-section-label">
              <Badge tone="purple">Suggested Allocation Analysis</Badge>
            </div>

            {selectedStudent.scoreComponents.length > 0 && (
              <div className="allocation-breakdown-grid">
                {selectedStudent.scoreComponents.map((component) => (
                  <div key={component.key}>
                    <div className="allocation-breakdown-value">
                      <span>{component.label}</span>
                      <strong>
                        {component.raw_score == null && component.comparison_score == null
                          ? 'Not assessed'
                          : `${component.raw_score ?? component.comparison_score}%`}
                      </strong>
                    </div>
                    <small>EWM weight: {component.weight}%</small>
                  </div>
                ))}
              </div>
            )}

            <p className="allocation-weight-hint">
              <span aria-hidden="true">?</span>
              <span>Criteria that better separate applicants receive more EWM weightage, student choice only helps resolve close scores.</span>
            </p>

            <div className="sticky-actions align-right">
              {renderApplicantActions(selectedStudent, true)}
            </div>
          </Card>
        </div>
        {renderDecisionDialog()}
      </div>
    );
  }

  if (mode === 'applicants' && selectedProject) {
    return (
      <div className="page-stack lecturer-applicant-page">
        <PageHeader
          eyebrow="Lecturer Project Applicants"
          title="Applicant List"
          description="⌂ FYP Project • Applicant List"
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToProjectList}>←</button>}
        />

        <Card className="selected-student-card selected-student-wide-card">
          <div className="lecturer-card-heading-row no-margin-bottom">
            <div>
              <h2>{selectedProject.title}</h2>
            </div>
            {!isLoadingApplicants && (
              <Badge tone="blue">{selectedForProject.length}/{selectedProject.quota}</Badge>
            )}
          </div>
          {isLoadingApplicants ? (
            <p className="empty-note applicant-assignment-loading" role="status" aria-live="polite">
              <span className="applicant-loading-spinner compact" aria-hidden="true" />
              Loading assigned student…
            </p>
          ) : selectedForProject.length > 0 ? (
            <div className="assigned-student-table" role="region" aria-label="Assigned students">
              <Table
                columns={['Student', 'Choice No.', 'CGPA', 'Suggested Allocation', 'Action', '']}
                rows={selectedForProject}
                renderRow={renderApplicantRow}
              />
            </div>
          ) : (
            <p className="empty-note">No student assigned.</p>
          )}
        </Card>

        <Card className="applicant-review-board-card">
          <div className="lecturer-card-heading-row applicant-review-heading">
            <div>
              <h2>Applicant List</h2>
            </div>
            {!isLoadingApplicants && (
              <Badge tone="blue">{remainingApplicants.length}</Badge>
            )}
          </div>
          {applicantNotice && <p className={`form-alert ${applicantNotice.type}`} role={applicantNotice.type === 'error' ? 'alert' : 'status'}>{applicantNotice.text}</p>}
          {isLoadingApplicants ? (
            <div className="applicant-loading-state" role="status" aria-live="polite">
              <span className="applicant-loading-spinner" aria-hidden="true" />
              <strong>Loading applicants…</strong>
            </div>
          ) : (
            <Table
            columns={[
              'Student',
              {
                key: 'choice-number',
                label: renderApplicantSortHeader('Choice No.', 'choice-first', 'choice-last', '↑', '↓'),
              },
              {
                key: 'cgpa',
                label: renderApplicantSortHeader('CGPA', 'cgpa-highest', 'cgpa-lowest', '↓', '↑'),
              },
              {
                key: 'suggested-allocation',
                label: renderApplicantSortHeader('Suggested Allocation', 'allocation-highest', 'allocation-lowest', '↓', '↑'),
              },
              {
                key: 'action-status',
                label: renderApplicantSortHeader('Action', 'action-unassigned-first', 'action-assigned-first', '↑', '↓'),
              },
              '',
            ]}
            rows={remainingApplicants}
            emptyMessage="No application"
            renderRow={renderApplicantRow}
            />
          )}
        </Card>
        {renderDecisionDialog()}
      </div>
    );
  }

  return (
    <div className="page-stack lecturer-project-list-page">
      <PageHeader
        title="FYP Project"
        description="⌂ FYP Project • Project List"
      />

      <Card className="lecturer-created-project-card lecturer-title-directory-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Project List</h2>
          </div>
          <div className="lecturer-title-list-actions">
          <ActivityDeadlineNotice policy={titlePolicy} />
          <button
  type="button"
  className="primary-btn small"
  onClick={() => {
    setFormData(emptyTitleForm);
    setTitleFieldErrors({});
    setSelectedDraft(null);
    setSelectedProject(null);
    setSelectedStudent(null);
    setMode('create');
  }}
>
  Create New Title
</button>
          </div>
        </div>

        <Table
  columns={['No.', 'Title', 'Applicants', 'Assigned / Quota', 'Student', 'Status', '']}
          rows={sortedProjects}
          emptyMessage="No title."
          renderRow={(project, index) => {
            const isApproved = project.status === 'Approved';
            const isPending = project.status === 'Pending Coordinator Review';
            const actionLabel = isPending ? 'Withdraw submitted title' : 'Delete title';
            return (
              <tr key={project.id}>
                <td>{index + 1}</td>
                <td>
                  <button type="button" className="table-link-name project-title-normal-link" onClick={() => openProjectDetail(project)}>
                    {project.title}
                  </button>
                </td>
                <td>{isApproved ? project.applicants : '—'}</td>
                <td>{project.allocated}/{project.quota}</td>
                <td>
  <span className="student-name-list">
    {project.assignedStudents?.length
      ? project.assignedStudents.map((studentName) => (
          <span key={studentName} className="student-name-line">
            {studentName}
          </span>
        ))
      : '—'}
  </span>
</td>

                <td><StatusPill status={getProjectStatusLabel(project.status)} /></td>

<td className="project-row-action-cell">
  <div className="project-row-actions">
    {!isApproved && (
      <button
        type="button"
        className="delete-title-icon-btn"
        onClick={() => isPending ? handleReturnTitleToDraft(project) : handleDeleteTitle(project)}
        title={actionLabel}
        aria-label={actionLabel}
        disabled={!titlePolicy.can_submit || isReturningTitle}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" />
        </svg>
      </button>
    )}

    {isApproved && <button
      type="button"
      className="row-arrow-btn"
      aria-label={`View applicants for ${project.title}`}
      onClick={() => openApplicants(project)}
    >
      ›
    </button>}
  </div>
</td>
              </tr>
            );
          }}
        />
      </Card>

      <Card className="lecturer-created-project-card draft-project-list-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2 ref={draftHeadingRef} tabIndex={-1}>Draft</h2>

          </div>
        </div>

        <Table
          columns={['No', 'Title', 'Last Edited', 'Status', '']}
          rows={backendDrafts}
          emptyMessage="No draft."
          renderRow={(project, index) => (
            <tr key={project.id}>
              <td>{index + 1}</td>
              <td>
                <button type="button" className="table-link-name project-title-normal-link" onClick={() => openDraft(project)}>{project.title}</button>
              </td>
              <td>{project.lastEdited}</td>
              <td><StatusPill status={getProjectStatusLabel(project.status)} /></td>
              <td className="project-row-action-cell draft-row-arrow-cell">
                <div className="project-row-actions">
                  <button
                    type="button"
                    className="delete-title-icon-btn"
                    onClick={() => handleDeleteTitle(project)}
                    title="Delete draft"
                    aria-label="Delete draft"
                  >
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" /></svg>
                  </button>
                  <button
                    type="button"
                    className="row-arrow-btn"
                    aria-label={`Edit draft ${project.title}`}
                    onClick={() => openDraft(project)}
                  >
                    ›
                  </button>
                </div>
              </td>
            </tr>
          )}
        />
      </Card>
    </div>
  );
}

function formatLecturerProposalDate(value) {
  if (!value) return 'Not available';

  const parsedDate = new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toLocaleString('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  return String(value);
}

function splitProposalTextList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);

  return String(value || '')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getOwnProposalReviewOutcome(status) {
  const value = String(status || '').toLowerCase();
  if (value.includes('approved')) return 'Approved';
  if (value.includes('rejected')) return 'Rejected';
  return 'Pending';
}

function getOwnProposalInitials(name) {
  const initials = String(name || '')
    .split(' ')
    .map((part) => part.trim()[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return initials || 'ST';
}

function convertLecturerOwnProposal(proposal) {
  const reviewOutcome = getOwnProposalReviewOutcome(proposal.status);
  const tools = splitProposalTextList(proposal.tools || proposal.student_tools_proficiency);
  const skills = splitProposalTextList(proposal.student_technical_skills);
  const courses = splitProposalTextList(proposal.student_completed_courses);

  return {
    id: proposal.id,
    studentId: proposal.student_id,
    studentName: proposal.student_name || 'Student',
    matricNo: proposal.student_matric_number || 'Matric number unavailable',
    cgpa: proposal.student_cgpa ?? 'Not available',
    email: proposal.student_email || 'Not available',
    phone: 'Not available',
    submittedOn: formatLecturerProposalDate(proposal.submitted_at),
    applicationRound: Number(proposal.application_round || 1),
    canReview: proposal.can_review ?? reviewOutcome === 'Pending',
    reviewBlockReason: proposal.review_block_reason || '',
    canRemoveApproval: proposal.can_remove_approval ?? reviewOutcome === 'Approved',
    allocationId: proposal.project_allocation_id ?? null,
    decisionReason: proposal.decision_reason || proposal.lecturer_response || '',
    proposedTitle: proposal.title || 'Untitled proposal',
    projectArea: proposal.area || 'Not specified',
    potentialCollaborator: proposal.collaborator || 'Not specified',
    proposalDescription: proposal.description || 'No project description submitted.',
    expectedOutcome: proposal.outcome || 'No expected outcome submitted.',
    studentSkills: skills.length ? skills : ['Not specified'],
    tools: tools.length ? tools : ['Not specified'],
    interests: proposal.area ? [proposal.area] : [],
    courses: courses.length ? courses : ['Not specified'],
    projectExperience: proposal.student_project_experience || 'Not specified',
    documents: (proposal.student_uploaded_documents || []).map((document) => ({
      id: document.id,
      name: document.name,
    })),
    lecturerDecision: proposal.lecturer_response || (reviewOutcome === 'Pending' ? 'Pending' : `${reviewOutcome} by Lecturer`),
    reviewOutcome,
    similarityReview: proposal.similarity_review,
    approvedOn: reviewOutcome === 'Approved' ? formatLecturerProposalDate(proposal.reviewed_at) : '',
    aiSummary: proposal.student_ai_summary || 'This proposal is stored in the backend and is ready for lecturer review.',
    aiReasons: [
      proposal.description ? 'The student provided a project description for lecturer review.' : 'The proposal does not include a detailed project description yet.',
      proposal.outcome ? 'The expected outcome is available for checking against FYP scope.' : 'The expected outcome should be clarified before approval.',
      tools.length ? `Declared tools include ${tools.slice(0, 3).join(', ')}.` : 'No tools were declared by the student.',
    ],
    duplicateFindings: [],
    lecturerDirectionAnalysis: 'Review this proposal against your preferred scope, supervision capacity, and title originality before approving.',
    aiConcerns: 'Confirm that the title is original, feasible for one FYP cycle, and aligned with the lecturer supervision direction.',
  };
}
export function LecturerApplicants({ routeParams = {} }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [proposalRows, setProposalRows] = useState([]);
  const selectedSubmissionId = routeParams.proposalId;
  const [proposalLoading, setProposalLoading] = useState(true);
  const [proposalError, setProposalError] = useState('');
  const [proposalAction, setProposalAction] = useState({ id: null, decision: '' });
  const [proposalDecision, setProposalDecision] = useState(null);
  const [proposalDecisionError, setProposalDecisionError] = useState('');
  const [proposalQuota, setProposalQuota] = useState(null);
  const [quotaDraft, setQuotaDraft] = useState(null);
  const [quotaSaving, setQuotaSaving] = useState(false);
  const [quotaError, setQuotaError] = useState('');

  async function loadLecturerOwnProposals() {
    setProposalLoading(true);
    setProposalError('');
    try {
      const [proposals, quota] = await Promise.all([
        applicationApi.getLecturerOwnProposals(),
        applicationApi.getOwnProposalQuota().catch(() => null),
      ]);
      setProposalRows((proposals || []).map(convertLecturerOwnProposal));
      setProposalQuota(quota?.proposal_quota ?? null);
    }
    catch (error) { setProposalRows([]); setProposalError(error.message || 'Failed to load proposals.'); }
    finally { setProposalLoading(false); }
  }
  useEffect(() => { loadLecturerOwnProposals(); }, [location.pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  useEffect(() => {
    if (proposalLoading || proposalAction.id !== null || proposalDecision || quotaSaving) return undefined;
    let active = true;
    let refreshing = false;
    async function refreshSubmissions() {
      if (document.visibilityState === 'hidden' || refreshing) return;
      refreshing = true;
      try {
        const [proposals, quota] = await Promise.all([
          applicationApi.getLecturerOwnProposals(),
          applicationApi.getOwnProposalQuota().catch(() => null),
        ]);
        if (active) {
          setProposalRows((proposals || []).map(convertLecturerOwnProposal));
          setProposalQuota(quota?.proposal_quota ?? null);
        }
      } catch {
        // Keep the current tables if a background refresh fails.
      } finally {
        refreshing = false;
      }
    }
    const poll = setInterval(refreshSubmissions, 30000);
    window.addEventListener('focus', refreshSubmissions);
    window.addEventListener('pageDataChanged', refreshSubmissions);
    document.addEventListener('visibilitychange', refreshSubmissions);
    return () => {
      active = false;
      clearInterval(poll);
      window.removeEventListener('focus', refreshSubmissions);
      window.removeEventListener('pageDataChanged', refreshSubmissions);
      document.removeEventListener('visibilitychange', refreshSubmissions);
    };
  }, [proposalLoading, proposalAction.id, proposalDecision, quotaSaving]);

  const selectedSubmission = proposalRows.find((item) => String(item.id) === selectedSubmissionId) || null;
  const approvedSubmissions = proposalRows.filter((item) => item.reviewOutcome === 'Approved');
  const pendingSubmissions = proposalRows.filter((item) => item.reviewOutcome === 'Pending');
  const rejectedSubmissions = proposalRows.filter((item) => item.reviewOutcome === 'Rejected');
  const quotaReached = proposalQuota !== null && approvedSubmissions.length >= proposalQuota;
  const quotaUnavailable = !proposalLoading && proposalQuota === null;
  const quotaBlockReason = quotaReached ? 'Approval limit reached.' : quotaUnavailable ? 'Approval limit unavailable.' : '';
  const quotaBusy = proposalLoading || quotaSaving || proposalAction.id !== null;

  async function saveProposalQuota(event) {
    event.preventDefault();
    if (quotaBusy || proposalQuota === null || quotaDraft === null || Number(quotaDraft) === proposalQuota) return;
    setQuotaSaving(true);
    setQuotaError('');
    try {
      const saved = await applicationApi.updateOwnProposalQuota(Number(quotaDraft));
      setProposalQuota(saved.proposal_quota);
      setQuotaDraft(null);
    } catch (error) {
      setQuotaError(error.message || 'Failed to save the approval limit.');
    } finally {
      setQuotaSaving(false);
    }
  }

  function openSubmission(id) {
    navigate(proposalDetailPath(id), { state: { returnTo: location.pathname + location.search } });
  }

  async function openProposalDocument(document) {
    if (!selectedSubmission) return;
    try {
      const blob = await applicationApi.viewOwnProposalDocument(selectedSubmission.id, document.id);
      const fileUrl = URL.createObjectURL(blob);
      window.open(fileUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(fileUrl), 60000);
    } catch (error) {
      setProposalError(error.message || 'Failed to open document.');
    }
  }

  function requestProposalDecision(item, decision) {
    if (proposalAction.id !== null || proposalLoading) return;
    const removing = decision === 'remove';
    if (removing ? item.reviewOutcome !== 'Approved' || !item.canRemoveApproval : item.reviewOutcome !== 'Pending' || !item.canReview) return;
    if (decision === 'Approved' && (quotaSaving || quotaBlockReason || !(item.similarityReview?.screening_available && item.similarityReview?.review_token))) return;
    setProposalDecisionError('');
    setProposalDecision({ item, student: { name: item.studentName }, action: removing ? 'remove' : decision === 'Approved' ? 'approve' : 'reject' });
  }

  const confirmProposalDecision = async () => {
    if (!proposalDecision || proposalAction.id !== null) return;
    const submissionId = proposalDecision.item.id;
    const removing = proposalDecision.action === 'remove';
    const decision = proposalDecision.action === 'approve' ? 'Approved' : 'Rejected';
    const currentItem = proposalRows.find((row) => row.id === submissionId);
    const canAct = currentItem && (removing
      ? currentItem.reviewOutcome === 'Approved' && currentItem.canRemoveApproval && currentItem.allocationId === proposalDecision.item.allocationId
      : currentItem.reviewOutcome === 'Pending' && currentItem.canReview);
    if (!canAct) {
      setProposalDecision(null);
      await loadLecturerOwnProposals();
      setProposalError('This proposal is no longer open for a lecturer decision. Its latest status is shown below.');
      return;
    }
    try {
      setProposalError('');
      setProposalDecisionError('');
      setProposalAction({ id: submissionId, decision: removing ? 'remove' : decision });
      if (removing) {
        await applicationApi.removeOwnProposalApproval(submissionId, proposalDecision.item.allocationId);
      } else {
        await applicationApi.reviewOwnProposal(submissionId, {
          status: decision,
          content_hash: currentItem.similarityReview?.content_hash,
          review_token: currentItem.similarityReview?.review_token,
          lecturer_response: decision === 'Approved' ? 'Approved by lecturer.' : 'Rejected by Lecturer',
        });
      }
      setProposalDecision(null);
      await loadLecturerOwnProposals();
    } catch (error) {
      await loadLecturerOwnProposals();
      const message = error.message || (removing ? 'Failed to remove this approval. Please try again.' : `Failed to ${decision.toLowerCase()} this proposal.`);
      if (removing) setProposalDecisionError(message);
      else setProposalError(message);
    } finally {
      setProposalAction({ id: null, decision: '' });
      if (!removing) setProposalDecision(null);
    }
  };

  function renderProposalDecisionDialog() {
    return proposalDecision && (
      <ApplicantDecisionDialog
        decision={proposalDecision}
        projectTitle={proposalDecision.item.proposedTitle}
        subject="proposal"
        saving={proposalAction.id !== null}
        error={proposalDecisionError}
        onCancel={() => { setProposalDecision(null); setProposalDecisionError(''); }}
        onConfirm={confirmProposalDecision}
      />
    );
  }

  function renderProposalActions(item, showLabels = false) {
    if (item.reviewOutcome === 'Approved') {
      return (
        <div className={`applicant-decision-actions${showLabels ? ' with-labels' : ''}`}>
          <button type="button" className="applicant-decision-btn delete-title-icon-btn remove"
            aria-label={`Remove ${item.studentName} from this title`} title={`Remove ${item.studentName} from this title`}
            disabled={proposalAction.id !== null || proposalLoading || !item.canRemoveApproval}
            onClick={() => requestProposalDecision(item, 'remove')}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
            </svg>
            {showLabels && <span>Remove student</span>}
          </button>
        </div>
      );
    }
    if (item.reviewOutcome !== 'Pending') return <Badge tone={item.reviewOutcome === 'Approved' ? 'green' : 'red'}>{reviewOutcomeLabel(item.reviewOutcome, item.decisionReason)}</Badge>;
    const saving = proposalAction.id !== null;
    const hasSimilarityReview = item.similarityReview?.screening_available && item.similarityReview?.review_token;
    return (
      <div className="applicant-decision-actions" aria-busy={proposalAction.id === item.id}>
        <button type="button" className="applicant-decision-btn approve"
          aria-label={`Approve proposal from ${item.studentName}`}
          title={!item.canReview ? item.reviewBlockReason : quotaBlockReason || (hasSimilarityReview ? 'Approve proposal' : 'Similarity screening must be available before approval')}
          disabled={saving || proposalLoading || quotaSaving || Boolean(quotaBlockReason) || !hasSimilarityReview || !item.canReview} onClick={() => requestProposalDecision(item, 'Approved')}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
        </button>
        <button type="button" className="applicant-decision-btn reject"
          aria-label={`Reject proposal from ${item.studentName}`} title={!item.canReview ? item.reviewBlockReason : 'Reject proposal'}
          disabled={saving || proposalLoading || !item.canReview} onClick={() => requestProposalDecision(item, 'Rejected')}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
    );
  }

  if (selectedSubmissionId && !selectedSubmission) {
    return (
      <div className="page-stack lecturer-own-proposal-page">
        <PageHeader title="Student Profile & FYP Details" backAction={<ProposalPageBack to={proposalListPath} label="Back to student titles" />} />
        <Card className="student-profile-review-card">
          {proposalLoading ? <p role="status">Loading student title…</p>
            : <p className="form-alert error" role="alert">{proposalError || 'Student title not found.'}</p>}
        </Card>
      </div>
    );
  }

  if (selectedSubmission && routeParams.category) {
    let topicKey = routeParams.topicKey || '';
    try { topicKey = decodeURIComponent(topicKey); } catch { /* The API reports malformed reference keys. */ }
    return <ProposalSimilarityPage key={`${selectedSubmission.id}:${topicKey || 'matches'}`}
      proposal={selectedSubmission} category={routeParams.category} topicKey={topicKey}
      returnTo={new URLSearchParams(location.search).get('from') === 'list' ? 'list' : 'details'} />;
  }

  if (selectedSubmission) {
    const returnPath = location.state?.returnTo;
    const backPath = typeof returnPath === 'string' && returnPath.startsWith(`${proposalDetailPath(selectedSubmission.id)}/matches/`)
      ? returnPath : proposalListPath;
    return (
      <div className="page-stack lecturer-own-proposal-page">
        <PageHeader
          eyebrow="Student-Proposed Title Review"
          title="Student Profile & FYP Details"
          backAction={<ProposalPageBack to={backPath} label={backPath === proposalListPath ? 'Back to student titles' : 'Back to similarity matches'} />}
        />

        {proposalError && <div className="form-alert error">{proposalError}</div>}
        {selectedSubmission.reviewOutcome === 'Pending' && quotaBlockReason && <p className="own-proposal-quota-note">{quotaBlockReason} <button type="button" className="table-link-name" onClick={() => navigate(proposalListPath)}>Go to Student Title</button></p>}
        {renderProposalDecisionDialog()}

        <div className="lecturer-student-detail-grid own-proposal-detail-grid">
          <Card className="student-profile-review-card own-proposal-profile-card">
            <div className="student-review-header">
              <div className="student-review-avatar">{getOwnProposalInitials(selectedSubmission.studentName)}</div>
              <div>
                <h2>{selectedSubmission.studentName}</h2>
                <p>{selectedSubmission.matricNo} • CGPA {selectedSubmission.cgpa}</p>
                <span>{selectedSubmission.email}</span>
              </div>
            </div>
            <SectionTitle title="Profile" />
            <div className="student-review-block">
              <strong>Technical skills</strong>
              <div className="tag-row compact-tags">{selectedSubmission.studentSkills.map((skill) => <span key={skill}>{skill}</span>)}</div>
            </div>
            <div className="student-review-block">
              <strong>Completed courses</strong>
              <ul>{selectedSubmission.courses.map((course) => <li key={course}>{course}</li>)}</ul>
            </div>
            <div className="student-review-block">
              <strong>Previous projects, internship tasks, or research experience</strong>
              <p>{selectedSubmission.projectExperience}</p>
            </div>
            <div className="student-review-block">
              <strong>Upload Documents</strong>
              {selectedSubmission.documents.length > 0 ? (
                <div className="student-doc-chip-list applicant-document-list own-proposal-document-list">
                  {selectedSubmission.documents.map((doc) => (
                    <ApplicantDocumentCard key={doc.id} doc={doc} proposalId={selectedSubmission.id} onOpen={openProposalDocument} />
                  ))}
                </div>
              ) : (
                <p className="empty-note">No documents uploaded in this student's profile yet.</p>
              )}
            </div>
          </Card>

          <div className="own-proposal-content-stack">
            <Card className="student-profile-review-card own-proposal-submitted-card">
              <div className="review-info-grid own-proposal-summary-grid">
                <div className="full-span">
                  <span className="own-proposal-field-label">Project title</span>
                  <p className="own-proposal-field-value">{selectedSubmission.proposedTitle}</p>
                </div>
                <div>
                  <span className="own-proposal-field-label">Tools</span>
                  <ul className="own-proposal-bullet-list">
                    {selectedSubmission.tools.map((tool, index) => <li key={`${tool}-${index}`}>{tool}</li>)}
                  </ul>
                </div>
                <div>
                  <span className="own-proposal-field-label">Potential collaborator</span>
                  <ul className="own-proposal-bullet-list">
                    {splitProposalTextList(selectedSubmission.potentialCollaborator).map((collaborator, index) => (
                      <li key={`${collaborator}-${index}`}>{collaborator}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <SectionTitle title="Description" />
              <div className="student-review-block">
                <strong>Project description</strong>
                <p>{selectedSubmission.proposalDescription}</p>
              </div>
              <div className="student-review-block">
                <strong>Expected outcome</strong>
                <p>{selectedSubmission.expectedOutcome}</p>
              </div>
              {selectedSubmission.reviewOutcome === 'Approved' && (
                <div className="sticky-actions align-right">
                  {renderProposalActions(selectedSubmission, true)}
                </div>
              )}
            </Card>

            {selectedSubmission.reviewOutcome !== 'Approved' && (
              <Card className="ai-review-card own-proposal-similarity-card">
                <h2>Topic similarity review</h2>
                <div className="own-proposal-similarity-row">
                  <div className="own-proposal-similarity-links">
                    <CompactSimilarityMatches review={selectedSubmission.similarityReview} proposalTitle={selectedSubmission.proposedTitle} proposalId={selectedSubmission.id} />
                  </div>
                  {renderProposalActions(selectedSubmission)}
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-stack lecturer-own-proposal-page">
      <PageHeader
        eyebrow="Own Proposal Management"
        title="Student Own-proposed Titles"
        description="⌂ FYP Project • Student Own-proposed Titles"
      />

      {proposalError && <div className="form-alert error">{proposalError}</div>}
      {renderProposalDecisionDialog()}
      <Card className="approved-own-proposal-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Approved</h2>
            {proposalQuota !== null && !proposalLoading && <p>{approvedSubmissions.length} of {proposalQuota} titles approved</p>}
          </div>
          <form className="own-proposal-quota-form" onSubmit={saveProposalQuota}>
            <Field label="Approval limit" className="own-proposal-quota-field" error={quotaError}>
              <input type="number" min="0" max="2147483647" step="1" required value={quotaDraft ?? proposalQuota ?? ''}
                disabled={quotaBusy || proposalQuota === null}
                onChange={(event) => { setQuotaDraft(event.target.value); setQuotaError(''); }} />
            </Field>
            <button type="submit" className="secondary-btn small" disabled={quotaBusy || proposalQuota === null || quotaDraft === null || Number(quotaDraft) === proposalQuota}>
              Save
            </button>
          </form>
        </div>
        {quotaUnavailable && <p className="own-proposal-quota-note" role="status">{quotaBlockReason} Reload the page to try again.</p>}
          <Table
            columns={['Student', 'Approved title', 'Approved on', 'Action']}
            rows={approvedSubmissions}
            emptyMessage={proposalLoading ? 'Loading approved titles…' : 'No approved titles.'}
            renderRow={(item) => (
              <tr key={`approved-${item.id}`}>
                <td>
                  <button type="button" className="table-link-name student-name-normal" onClick={() => openSubmission(item.id)}>{item.studentName}</button>
                  <span className="table-subtext">{item.matricNo}</span>
                </td>
                <td>
                  <button type="button" className="table-link-name proposal-title-normal-link" title={item.proposedTitle} onClick={() => openSubmission(item.id)}>{item.proposedTitle}</button>
                </td>
                <td>{item.approvedOn || 'Not available'}</td>
                <td>
                  <div className="proposal-action-row">
                    {renderProposalActions(item)}
                    <button
                      type="button"
                      className="row-arrow-btn"
                      aria-label={`View title details for ${item.proposedTitle}`}
                      onClick={() => openSubmission(item.id)}
                    >
                      ›
                    </button>
                  </div>
                </td>
              </tr>
            )}
          />
      </Card>

      <Card className="own-proposal-inbox-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Pending</h2>
          </div>
          <span className="own-proposal-count">{pendingSubmissions.length}</span>
        </div>

          <Table
            columns={['Student', 'Submitted title', 'Submitted on', 'Action']}
            rows={pendingSubmissions}
            emptyMessage={proposalLoading ? 'Loading pending titles…' : 'No pending titles.'}
            renderRow={(item) => {
              return (
                <tr key={item.id}>
                  <td>
                    <span className="student-name-normal">{item.studentName}</span>
                    <span className="table-subtext">{item.matricNo}</span>
                  </td>
                  <td>
                    <button type="button" className="table-link-name proposal-title-normal-link" title={item.proposedTitle} onClick={() => openSubmission(item.id)}>{item.proposedTitle}</button>
                    <CompactSimilarityMatches review={item.similarityReview} proposalTitle={item.proposedTitle} proposalId={item.id} returnTo="list" />
                  </td>
                  <td>{item.submittedOn}</td>
                  <td>
                    <div className="proposal-action-row">
                      {renderProposalActions(item)}
                      <button
                        type="button"
                        className="row-arrow-btn"
                        aria-label={`View title details for ${item.proposedTitle}`}
                        onClick={() => openSubmission(item.id)}
                      >
                        ›
                      </button>
                    </div>
                  </td>
                </tr>
              );
            }}
          />
      </Card>

      <Card className="own-proposal-inbox-card">
        <div className="lecturer-card-heading-row"><h2>Rejected</h2><span className="own-proposal-count">{rejectedSubmissions.length}</span></div>
          <Table columns={['Student', 'Submitted title', 'Submitted on', 'Decision']} rows={rejectedSubmissions}
            emptyMessage={proposalLoading ? 'Loading rejected titles…' : 'No rejected titles.'} renderRow={(item) => (
            <tr key={item.id}>
              <td><button type="button" className="table-link-name student-name-normal" onClick={() => openSubmission(item.id)}>{item.studentName}</button><span className="table-subtext">{item.matricNo}</span></td>
              <td><button type="button" className="table-link-name proposal-title-normal-link" onClick={() => openSubmission(item.id)}>{item.proposedTitle}</button></td>
              <td>{item.submittedOn}</td>
              <td>{renderProposalActions(item)}</td>
            </tr>
          )} />
      </Card>
    </div>
  );
}

export function LecturerProfile({ setCurrentPage, currentUser, profileRole = 'lecturer' }) {
  const profileApi = profileRole === 'coordinator' ? coordinatorProfileApi : lecturerProfileApi;
  const profileRoleLabel = profileRole === 'coordinator' ? 'Coordinator' : 'Lecturer';
  const showOwnProposedTitles = profileRole === 'lecturer';
  const profilePictureInputRef = useRef(null);

  const [profileForm, setProfileForm] = useState({
  full_name: '',
  staff_id: '',
  email: '',
  phone_number: '',
  department: '',
  office_location: '',
  consultation_hours: '',
  expertise_research_area: '',
  preferred_scope: '',
  expected_fyp_level: '',
});

const [isSavingProfile, setIsSavingProfile] = useState(false);
const [profilePictureUrl, setProfilePictureUrl] = useState(currentUser?.profile_picture_url || '');
const [selectedProfilePicture, setSelectedProfilePicture] = useState(null);
const [profilePicturePreview, setProfilePicturePreview] = useState('');
const [isProfilePictureViewerOpen, setIsProfilePictureViewerOpen] = useState(false);
const [isUploadingProfilePicture, setIsUploadingProfilePicture] = useState(false);
const [isRemovingProfilePicture, setIsRemovingProfilePicture] = useState(false);
const [profileMessage, setProfileMessage] = useState('');
const [profileError, setProfileError] = useState('');
const [profileFieldErrors, setProfileFieldErrors] = useState({});
const [profilePictureError, setProfilePictureError] = useState('');
const profileFormRef = useRef(null);

function updateProfileField(field, value) {
  setProfileForm((current) => ({
    ...current,
    [field]: value,
  }));
  setProfileFieldErrors(current => {
    const next = { ...current };
    delete next[field];
    return next;
  });
}

function fillProfileFromBackend(profile) {
  setProfileForm({
    full_name: profile.full_name || '',
    staff_id: profile.staff_id || '',
    email: profile.email || '',
    phone_number: profile.phone_number || '',
    department: profile.department || '',
    office_location: profile.office_location || '',
    consultation_hours: profile.consultation_hours || '',
    expertise_research_area: profile.expertise_research_area || '',
    preferred_scope: profile.preferred_scope || '',
    expected_fyp_level: profile.expected_fyp_level || '',
  });
}

useEffect(() => {
  loadLecturerProfile();
}, [profileApi]);

useEffect(() => {
  if (!selectedProfilePicture) {
    setProfilePictureUrl(currentUser?.profile_picture_url || '');
  }
}, [currentUser?.profile_picture_url, selectedProfilePicture]);

useEffect(() => () => {
  if (profilePicturePreview) URL.revokeObjectURL(profilePicturePreview);
}, [profilePicturePreview]);

async function loadLecturerProfile() {
  try {
    const profile = await profileApi.getMyProfile();
    fillProfileFromBackend(profile);
  } catch (error) {
    setProfileError(error.message || `Failed to load ${profileRole} profile.`);
  }
}

async function handleSaveLecturerProfile() {
  setProfileMessage('');
  setProfileError('');
  if (!validateNativeFields(profileFormRef)) return;
  setProfileFieldErrors({});
  setIsSavingProfile(true);

  try {
    const updatedProfile = await profileApi.updateMyProfile({
      full_name: profileForm.full_name,
      staff_id: profileForm.staff_id,
      phone_number: profileForm.phone_number,
      department: profileForm.department,
      office_location: profileForm.office_location,
      consultation_hours: profileForm.consultation_hours,
      expertise_research_area: profileForm.expertise_research_area,
      ...(showOwnProposedTitles ? {
        preferred_scope: profileForm.preferred_scope,
        expected_fyp_level: profileForm.expected_fyp_level,
      } : {}),
    });

    fillProfileFromBackend(updatedProfile);

const fullName = updatedProfile.full_name || profileForm.full_name || '';
const nameParts = fullName.trim().split(' ');

const storedUser =
  JSON.parse(sessionStorage.getItem('fypAuthUser') || 'null') ||
  JSON.parse(localStorage.getItem('fypAuthUser') || 'null');

if (storedUser) {
  const updatedUser = {
    ...storedUser,
    first_name: nameParts[0] || storedUser.first_name,
    last_name: nameParts.slice(1).join(' ') || '',
    full_name: fullName,
    name: fullName,
  };

  sessionStorage.setItem('fypAuthUser', JSON.stringify(updatedUser));
  localStorage.setItem('fypAuthUser', JSON.stringify(updatedUser));

  window.dispatchEvent(new Event('fypUserUpdated'));
}

setProfileMessage(`${profileRoleLabel} profile saved successfully.`);
  } catch (error) {
    const fields = getApiFieldErrors(error, Object.fromEntries(Object.keys(profileForm).map(key => [key, key])));
    if (Object.keys(fields).length) {
      setProfileFieldErrors(fields);
      focusFirstInvalid(profileFormRef);
    } else setProfileError(error.message || `Failed to save ${profileRole} profile.`);
  } finally {
    setIsSavingProfile(false);
  }
}

function handleProfilePictureSelection(event) {
  const file = event.target.files?.[0] || null;
  setProfileError('');
  setProfileMessage('');
  setProfilePictureError('');

  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    setProfilePictureError('Please choose a PNG, JPG, JPEG, or WEBP image.');
    event.target.value = '';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    setProfilePictureError('Profile picture size cannot exceed 5 MB.');
    event.target.value = '';
    return;
  }

  if (profilePicturePreview) URL.revokeObjectURL(profilePicturePreview);
  setSelectedProfilePicture(file);
  setProfilePicturePreview(URL.createObjectURL(file));
}

async function handleUploadProfilePicture() {
  if (!selectedProfilePicture) return;

  setProfileError('');
  setProfileMessage('');
  setIsUploadingProfilePicture(true);
  try {
    const updatedUser = await profileApi.uploadProfilePicture(selectedProfilePicture);
    authStorage.updateUser(updatedUser);
    setProfilePictureUrl(updatedUser.profile_picture_url || '');
    setSelectedProfilePicture(null);
    setProfilePicturePreview('');
    setIsProfilePictureViewerOpen(false);
    if (profilePictureInputRef.current) profilePictureInputRef.current.value = '';
    setProfileMessage('Profile picture updated successfully.');
  } catch (error) {
    setProfileError(error.message || 'Failed to upload profile picture.');
  } finally {
    setIsUploadingProfilePicture(false);
  }
}

async function handleRemoveProfilePicture() {
  if (!(await confirmAction('Remove your current profile picture?', { tone: 'danger', confirmLabel: 'Remove' }))) return;

  setProfileError('');
  setProfileMessage('');
  setIsRemovingProfilePicture(true);
  try {
    const updatedUser = await profileApi.deleteProfilePicture();
    authStorage.updateUser(updatedUser);
    setProfilePictureUrl('');
    setSelectedProfilePicture(null);
    setProfilePicturePreview('');
    setIsProfilePictureViewerOpen(false);
    if (profilePictureInputRef.current) profilePictureInputRef.current.value = '';
    setProfileMessage('Profile picture removed. Your initials are now shown as the fallback.');
  } catch (error) {
    setProfileError(error.message || 'Failed to remove profile picture.');
  } finally {
    setIsRemovingProfilePicture(false);
  }
}

  return (
    <div ref={profileFormRef} className="page-stack lecturer-profile-student-layout">
      <PageHeader title="My Profile" />

      {profileError && <div className="form-alert error">{profileError}</div>}
      {profileMessage && <div className="form-alert success">{profileMessage}</div>}

      <div className="two-column wide-left student-profile-form-layout lecturer-profile-form-layout">
        <div className="lecturer-profile-left-column">
          <Card className="lecturer-profile-main-card">
            <div className="form-grid lecturer-profile-form-grid">
              <Field label="Full name" error={profileFieldErrors.full_name}>
                <input
                  value={profileForm.full_name}
                  onChange={(event) => updateProfileField('full_name', event.target.value)}
                />
              </Field>
              <Field label="Staff ID" error={profileFieldErrors.staff_id}>
                <input
                  value={profileForm.staff_id}
                  onChange={(event) => updateProfileField('staff_id', event.target.value)}
                />
              </Field>
              <Field label="Email address">
                <input
                  type="email"
                  value={profileForm.email || currentUser?.email || ''}
                  readOnly
                />
              </Field>
              <Field label="Phone number" error={profileFieldErrors.phone_number}>
                <input
                  value={profileForm.phone_number}
                  onChange={(event) => updateProfileField('phone_number', event.target.value)}
                />
              </Field>
              <Field label="Department" error={profileFieldErrors.department}>
                <select
                  value={profileForm.department}
                  onChange={(event) => updateProfileField('department', event.target.value)}
                >
                  <option value="">Select department</option>
                  <option value="Software Engineering">Software Engineering</option>
                  <option value="Computer System & Network">Computer System & Network</option>
                  <option value="Artificial Intelligence">Artificial Intelligence</option>
                  <option value="Information System">Information System</option>
                  <option value="Multimedia">Multimedia</option>
                </select>
              </Field>
              <Field label="Office location" error={profileFieldErrors.office_location}>
                <input
                  value={profileForm.office_location}
                  onChange={(event) => updateProfileField('office_location', event.target.value)}
                />
              </Field>
              <Field label="Consultation hours" error={profileFieldErrors.consultation_hours}>
                <input
                  value={profileForm.consultation_hours}
                  onChange={(event) => updateProfileField('consultation_hours', event.target.value)}
                />
              </Field>
            </div>

            <Field label="Expertise / Research area" error={profileFieldErrors.expertise_research_area}>
              <textarea
                className="organized-textarea"
                rows={4}
                value={profileForm.expertise_research_area}
                onChange={(event) => updateProfileField('expertise_research_area', event.target.value)}
              />
            </Field>
          </Card>

          {showOwnProposedTitles && <Card className="lecturer-profile-main-card lecturer-profile-proposal-card">
            <SectionTitle title="Student Own-proposed Titles" />

            <div className="profile-two-textarea-row lecturer-proposal-textarea-row">
              <Field label="Preferred scope" error={profileFieldErrors.preferred_scope}>
                <textarea
                  className="organized-textarea"
                  value={profileForm.preferred_scope}
                  onChange={(event) => updateProfileField('preferred_scope', event.target.value)}
                />
              </Field>
              <Field label="Expected FYP level" error={profileFieldErrors.expected_fyp_level}>
                <textarea
                  className="organized-textarea"
                  value={profileForm.expected_fyp_level}
                  onChange={(event) => updateProfileField('expected_fyp_level', event.target.value)}
                />
              </Field>
            </div>

            <div className="sticky-actions align-right lecturer-profile-actions">
              <button className="secondary-btn" onClick={() => setCurrentPage(`${profileRole}Dashboard`)}>Cancel</button>
              <button
                type="button"
                className="primary-btn"
                onClick={handleSaveLecturerProfile}
                disabled={isSavingProfile}
              >
                {isSavingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </Card>}
          {!showOwnProposedTitles && (
            <div className="sticky-actions align-right lecturer-profile-actions">
              <button className="secondary-btn" onClick={() => setCurrentPage('coordinatorDashboard')}>Cancel</button>
              <button
                type="button"
                className="primary-btn"
                onClick={handleSaveLecturerProfile}
                disabled={isSavingProfile}
              >
                {isSavingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          )}
        </div>

        <aside className="student-profile-sidebar lecturer-profile-sidebar">
          <div className="profile-picture-standalone lecturer-profile-picture-standalone">
            <input
              ref={profilePictureInputRef}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              onChange={handleProfilePictureSelection}
            />
            <div className="profile-picture-trigger">
              <button
                type="button"
                className="profile-picture-view-button"
                onClick={() => {
                  if (profilePicturePreview || profilePictureUrl) {
                    setIsProfilePictureViewerOpen(true);
                  } else {
                    profilePictureInputRef.current?.click();
                  }
                }}
                disabled={isUploadingProfilePicture || isRemovingProfilePicture}
                aria-label={profilePicturePreview || profilePictureUrl ? 'View profile picture' : 'Choose a profile picture'}
                title={profilePicturePreview || profilePictureUrl ? 'View profile picture' : 'Choose a profile picture'}
              >
                <Avatar
                  name={profileForm.full_name || `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`}
                  imageUrl={profilePicturePreview || profilePictureUrl}
                  className="profile-picture-preview"
                />
              </button>
              <button
                type="button"
                className="profile-picture-camera"
                aria-invalid={profilePictureError ? true : undefined}
                aria-describedby={profilePictureError ? 'staff-profile-picture-error' : undefined}
                onClick={() => profilePictureInputRef.current?.click()}
                disabled={isUploadingProfilePicture || isRemovingProfilePicture}
                aria-label="Choose a new profile picture"
                title="Choose a new profile picture"
              >
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M8.5 6.5 10 4.75h4l1.5 1.75H18A2.5 2.5 0 0 1 20.5 9v7A2.5 2.5 0 0 1 18 18.5H6A2.5 2.5 0 0 1 3.5 16V9A2.5 2.5 0 0 1 6 6.5h2.5Z" />
                  <circle cx="12" cy="12.5" r="3" />
                  <path d="M18.5 2.75v4M16.5 4.75h4" />
                </svg>
              </button>
            </div>

            {selectedProfilePicture && (
              <span className="profile-picture-hint">{selectedProfilePicture.name}</span>
            )}
            {profilePictureError && <small id="staff-profile-picture-error" className="field-error" role="alert">{profilePictureError}</small>}

            <div className="profile-picture-actions">
              {selectedProfilePicture && (
                <button
                  type="button"
                  className="primary-btn small"
                  onClick={handleUploadProfilePicture}
                  disabled={!selectedProfilePicture || isUploadingProfilePicture || isRemovingProfilePicture}
                >
                  {isUploadingProfilePicture ? 'Uploading...' : 'Upload photo'}
                </button>
              )}
              {profilePictureUrl && (
                <button
                  type="button"
                  className="profile-picture-remove-btn"
                  onClick={handleRemoveProfilePicture}
                  disabled={isUploadingProfilePicture || isRemovingProfilePicture}
                >
                  {isRemovingProfilePicture ? 'Removing...' : 'Remove'}
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {isProfilePictureViewerOpen && (
        <ProfilePictureViewer
          name={profileForm.full_name || `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim()}
          imageUrl={profilePicturePreview || profilePictureUrl}
          onClose={() => setIsProfilePictureViewerOpen(false)}
        />
      )}
    </div>
  );
}

export function LecturerAcademicProjectPage({ currentUser, setCurrentPage }) {
  const [submissions, setSubmissions] = useState([]);
  const [activeType, setActiveType] = useState('monitoring');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function loadSubmissions() {
      try {
        setIsLoading(true);
        setError('');
        const data = await academicProjectApi.getLecturerSubmissions();
        if (!cancelled) setSubmissions(Array.isArray(data?.submissions) ? data.submissions : []);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load student evaluations.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadSubmissions();
    window.addEventListener('pageDataChanged', loadSubmissions);
    return () => { cancelled = true; window.removeEventListener('pageDataChanged', loadSubmissions); };
  }, [currentUser?.id]);

  const visibleSubmissions = useMemo(
    () => submissions.filter((submission) => submission.submission_type === activeType),
    [activeType, submissions]
  );
  return (
    <div className="academic-project-page lecturer-academic-project-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Evaluation</h1>
          <span><Breadcrumb>Evaluation • Student Evaluations</Breadcrumb></span>
        </div>
      </section>

      <section className="portal-hero-content lecturer-submission-content">
        <Card className="lecturer-submission-card">
          <div className="lecturer-submission-heading">
            <div>
              <h2>Student evaluations</h2>
            </div>
            <div className="submission-filter-tabs" role="tablist" aria-label="Evaluation type">
              {[
                ['monitoring', 'Monitoring'],
                ['viva', 'Viva'],
                ['final_report', 'Final Report'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={activeType === key ? 'active' : ''}
                  onClick={() => setActiveType(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && <div className="form-alert error lecturer-submission-alert">{error}</div>}
          <Table
            columns={activeType === 'final_report'
              ? ['Student', 'Project', 'Last updated', 'Link']
              : ['Student', 'Project', 'Last updated', 'Link', 'Evaluation']}
            rows={visibleSubmissions}
            renderRow={(submission) => (
              <tr key={submission.id}>
                <td>
                  <strong>{submission.student_name}</strong>
                  <span className="table-subtext">{submission.matric_number || 'Matric number unavailable'}</span>
                </td>
                <td>
                  <strong>{submission.project_title}</strong>
                  <span className="table-subtext">Academic Project {submission.project_phase ?? 1}</span>
                </td>
                <td>{submission.updated_at ? new Date(submission.updated_at).toLocaleString('en-MY') : '-'}</td>
                <td>
                  <a className="submission-visible-link" href={submission.link_url} target="_blank" rel="noreferrer">
                    {submission.link_url}
                  </a>
                </td>
                {activeType !== 'final_report' && (
                  <td>
                    {submission.can_evaluate ? (
                      <button
                        type="button"
                        className="secondary-btn small"
                        onClick={() => setCurrentPage('lecturerEvaluation', { submissionId: submission.id })}
                      >
                        {submission.evaluation?.status === 'published' ? 'View' : 'Evaluate'}
                      </button>
                    ) : (
                      <span className="table-subtext">Supervisor · View only</span>
                    )}
                  </td>
                )}
              </tr>
            )}
          />

          {!isLoading && visibleSubmissions.length === 0 && !error && (
            <div className="lecturer-submission-empty">No submissions.</div>
          )}
          {isLoading && <div className="lecturer-submission-empty">Loading student evaluations...</div>}
        </Card>

      </section>
    </div>
  );
}

export function LecturerEvaluationPage({ currentUser, setCurrentPage, routeParams }) {
  const [submission, setSubmission] = useState(null);
  const [evaluationForm, setEvaluationForm] = useState({ overall_result: '', feedback: '', criteria: {} });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [evaluationAction, setEvaluationAction] = useState('');
  const [evaluationNotice, setEvaluationNotice] = useState('');
  const [evaluationNoticeTone, setEvaluationNoticeTone] = useState('success');
  const evaluationNoticeRef = useRef(null);

  useEffect(() => {
    if (evaluationNotice && evaluationNoticeTone === 'success') {
      evaluationNoticeRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [evaluationNotice, evaluationNoticeTone]);

  function populateEvaluation(item) {
    const allowedRatings = new Set(item.rating_options || []);
    const allowedOverallResults = new Set(item.overall_result_options || []);
    const savedRatings = Object.fromEntries(
      (item.evaluation?.criteria || []).map((criterion) => [
        criterion.code,
        allowedRatings.has(criterion.rating) ? criterion.rating : '',
      ])
    );
    setSubmission(item);
    setEvaluationForm({
      overall_result: allowedOverallResults.has(item.evaluation?.overall_result)
        ? item.evaluation.overall_result
        : '',
      feedback: item.evaluation?.feedback || '',
      criteria: Object.fromEntries(
        (item.rubric || []).map((criterion) => [criterion.code, savedRatings[criterion.code] || ''])
      ),
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function loadEvaluation() {
      const submissionId = Number(routeParams?.submissionId);
      if (!submissionId) {
        setError('No evaluation was selected. Return to student evaluations and choose Evaluate.');
        setIsLoading(false);
        return;
      }
      try {
        setIsLoading(true);
        setError('');
        const data = await academicProjectApi.getLecturerSubmissions();
        const item = (Array.isArray(data?.submissions) ? data.submissions : [])
          .find((candidate) => candidate.id === submissionId && candidate.can_evaluate);
        if (!item) throw new Error('This evaluation was not found or is no longer assigned to you.');
        if (!cancelled) populateEvaluation(item);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load the evaluation.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadEvaluation();
    return () => { cancelled = true; };
  }, [currentUser?.id, routeParams?.submissionId]);

  async function submitEvaluation(publish) {
    if (!submission || evaluationAction) return;
    const payload = {
      overall_result: evaluationForm.overall_result || null,
      feedback: evaluationForm.feedback || null,
      criteria: Object.fromEntries(
        Object.entries(evaluationForm.criteria).filter(([, rating]) => Boolean(rating))
      ),
    };
    setEvaluationAction(publish ? 'publish' : 'save');
    setEvaluationNotice('');
    try {
      const data = publish
        ? await academicProjectApi.publishEvaluation(submission.id, payload)
        : await academicProjectApi.saveEvaluationDraft(submission.id, payload);
      populateEvaluation({ ...submission, evaluation: data.evaluation });
      setEvaluationNoticeTone('success');
      setEvaluationNotice(publish ? 'Result published to the student.' : 'Evaluation draft saved.');
    } catch (actionError) {
      setEvaluationNoticeTone('error');
      setEvaluationNotice(actionError.message || 'Failed to save the evaluation.');
    } finally {
      setEvaluationAction('');
    }
  }

  return (
    <div className="academic-project-page lecturer-evaluation-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <div className="hero-back-row">
            <ProposalPageBack to="/lecturer/academic-project/submissions" label="Back to evaluations" />
          </div>
          <h1>Evaluation</h1>
          <span><Breadcrumb>Evaluation • Student Evaluation</Breadcrumb></span>
        </div>
      </section>

      <section className="portal-hero-content lecturer-submission-content">
        {isLoading && <Card><div className="lecturer-submission-empty">Loading evaluation...</div></Card>}
        {!isLoading && error && (
          <Card>
            <div className="form-alert error">{error}</div>
          </Card>
        )}
        {!isLoading && submission && evaluationNotice && evaluationNoticeTone === 'success' && (
          <div className="form-alert success lecturer-evaluation-notice" role="status" ref={evaluationNoticeRef}>{evaluationNotice}</div>
        )}
        {!isLoading && submission && (
          <Card className="lecturer-evaluation-card">
            <div className="lecturer-evaluation-heading">
              <div>
                <h2>{submission.submission_type === 'monitoring' ? 'Monitoring' : 'Viva'} evaluation</h2>
                <p>{submission.student_name} · {submission.project_title} · Academic Project {submission.project_phase ?? 1}</p>
              </div>
              <Badge tone={submission.evaluation?.status === 'published' ? 'green' : 'amber'}>
                {submission.evaluation?.status === 'published' ? 'Published' : 'Draft'}
              </Badge>
            </div>

            <div className="lecturer-evaluation-body">
              <div className="student-result-summary">
                <span>
                  Evaluated by: <strong>{submission.evaluation?.evaluator_name
                    || currentUser?.full_name
                    || [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(' ')
                    || 'Current lecturer'}</strong>
                </span>
                <span>Overall Result: <strong>{evaluationForm.overall_result || 'Not selected'}</strong></span>
              </div>
              <div className="evaluation-rubric-wrap">
                <table className="evaluation-rubric-table">
                  <thead><tr><th>No</th><th>Criteria/Dimension</th><th>Evaluation</th></tr></thead>
                  <tbody>
                    {(submission.rubric || []).flatMap((criterion, index, criteria) => [
                      ...(index === 0 || criteria[index - 1].category !== criterion.category
                        ? [
                            <tr className="evaluation-category-row" key={`category-${criterion.category}`}>
                              <td colSpan="3">{criterion.category}</td>
                            </tr>,
                          ]
                        : []),
                      <tr key={criterion.code}>
                        <td>{index + 1}</td>
                        <td>{criterion.label}</td>
                        <td>
                          <select
                            value={evaluationForm.criteria[criterion.code] || ''}
                            disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                            onChange={(event) => setEvaluationForm((current) => ({
                              ...current,
                              criteria: { ...current.criteria, [criterion.code]: event.target.value },
                            }))}
                          >
                            <option value="">Select rating</option>
                            {(submission.rating_options || []).map((rating) => (
                              <option key={rating} value={rating}>{rating}</option>
                            ))}
                          </select>
                        </td>
                      </tr>,
                    ])}
                    <tr className="evaluation-category-row">
                      <td colSpan="3">Overall</td>
                    </tr>
                    <tr className="evaluation-overall-row">
                      <td />
                      <td><strong>Overall Result</strong></td>
                      <td>
                        <select
                          value={evaluationForm.overall_result}
                          disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                          onChange={(event) => setEvaluationForm((current) => ({ ...current, overall_result: event.target.value }))}
                        >
                          <option value="">Select overall result</option>
                          {(submission.overall_result_options || []).map((result) => (
                            <option key={result} value={result}>{result}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="evaluation-comment-box">
                <div className="evaluation-comment-title">Comment/Suggestion</div>
                <div className="evaluation-comment-control">
                  <textarea
                    rows="5"
                    value={evaluationForm.feedback}
                    disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                    onChange={(event) => setEvaluationForm((current) => ({ ...current, feedback: event.target.value }))}
                    placeholder="Enter comment or suggestion for the student"
                    aria-label="Comment or suggestion"
                  />
                </div>
              </div>

              {evaluationNotice && evaluationNoticeTone === 'error' && <div className="form-alert error" role="alert">{evaluationNotice}</div>}
              {submission.evaluation?.status !== 'published' && (
                <div className="lecturer-evaluation-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={Boolean(evaluationAction)}
                    onClick={() => submitEvaluation(false)}
                  >
                    {evaluationAction === 'save' ? 'Saving...' : 'Save draft'}
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={Boolean(evaluationAction)}
                    onClick={() => submitEvaluation(true)}
                  >
                    {evaluationAction === 'publish' ? 'Publishing...' : 'Publish'}
                  </button>
                </div>
              )}
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}
