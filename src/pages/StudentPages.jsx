import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authStorage, studentProfileApi, fypTitleApi, suitabilityApi, applicationApi, templateFileApi, announcementApi, deadlineApi, panelApi, academicProjectApi } from '../services/api';
import ActivityDeadlineNotice from '../components/ActivityDeadlineNotice.jsx';
import { formatMalaysiaTime, livePolicyState, useActivityPolicies } from '../services/deadlinePolicy.js';
import { applications, projects } from '../data/mockData.js';
import { ProjectCategoryIcon } from '../components/DepartmentTabs.jsx';
import { Avatar, ProfilePictureViewer, Breadcrumb, Badge, Card, Field, PageHeader, ProgressBar, ScoreRing, SectionTitle, StatCard, StatusPill, Table } from '../components/UI.jsx';

const NO_PROJECT_EXPERIENCE = 'No prior project, internship, or research experience';

function getCurrentUserDisplayName(currentUser, fallback = 'Student') {
  const fullName = currentUser?.full_name || currentUser?.name;
  const splitName = `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim();

  return (fullName || splitName || fallback).trim();
}

export function StudentDashboard({ setCurrentPage, currentUser }) {
  const { getPolicy } = useActivityPolicies();
  const simpleMatches = projects.slice(0, 2);
  const welcomeName = getCurrentUserDisplayName(currentUser);
  const [latestAnnouncements, setLatestAnnouncements] = useState([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementsError, setAnnouncementsError] = useState('');
  const [deadlineEvents, setDeadlineEvents] = useState([]);
  const [deadlinesLoading, setDeadlinesLoading] = useState(true);
  const [deadlinesError, setDeadlinesError] = useState('');
  const [projectInformation, setProjectInformation] = useState(null);
  const [projectLoading, setProjectLoading] = useState(true);
  const [projectError, setProjectError] = useState('');

  useEffect(() => {
    async function loadProjectInformation() {
      try {
        setProjectLoading(true);
        setProjectError('');
        const data = await panelApi.getStudentProject();
        setProjectInformation(data?.project || null);
      } catch (loadError) {
        setProjectInformation(null);
        setProjectError(loadError.message || 'Failed to load project information.');
      } finally {
        setProjectLoading(false);
      }
    }

    loadProjectInformation();
  }, [currentUser?.id]);

  useEffect(() => {
    async function loadAnnouncements() {
      try {
        setAnnouncementsLoading(true);
        setAnnouncementsError('');
        const data = await announcementApi.listForStudent();
        setLatestAnnouncements(Array.isArray(data) ? data : []);
      } catch (loadError) {
        setAnnouncementsError(loadError.message || 'Failed to load announcements.');
      } finally {
        setAnnouncementsLoading(false);
      }
    }

    loadAnnouncements();
  }, [currentUser?.id]);

  useEffect(() => {
    async function loadDeadlines() {
      try {
        setDeadlinesLoading(true);
        setDeadlinesError('');
        const data = await deadlineApi.listForStudent();
        setDeadlineEvents(Array.isArray(data) ? data : []);
      } catch (loadError) {
        setDeadlinesError(loadError.message || 'Failed to load deadlines.');
      } finally {
        setDeadlinesLoading(false);
      }
    }

    loadDeadlines();
  }, [currentUser?.id]);

  function formatAnnouncementDate(value, timeOnly = false) {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? '-'
      : new Intl.DateTimeFormat('en-MY', {
          ...(timeOnly
            ? { hour: '2-digit', minute: '2-digit', hour12: false }
            : { day: 'numeric', month: 'short', year: 'numeric' }),
          timeZone: 'Asia/Kuala_Lumpur',
        }).format(date);
  }

  function formatDeadlineDate(value) {
    if (!value) return 'Not set';
    const date = new Date(`${value}T00:00:00+08:00`);
    return Number.isNaN(date.getTime())
      ? 'Not set'
      : date.toLocaleDateString('en-MY', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kuala_Lumpur',
        });
  }

  function getDeadlineStatus(value) {
    if (!value) return 'Not set';
    const malaysiaToday = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Kuala_Lumpur',
    }).format(new Date());
    if (value < malaysiaToday) return 'Closed';
    if (value === malaysiaToday) return 'Due today';
    return 'Upcoming';
  }

  return (
    <div className="student-dashboard-page">
      <section className="student-dashboard-hero student-dashboard-image-hero">
        <div className="dashboard-hero-inner">
          <div className="dashboard-hero-text">
            <h1>Welcome {welcomeName}!</h1>
            <p className="hero-breadcrumb dashboard-breadcrumb">
              <Breadcrumb>Dashboard • Latest Updated</Breadcrumb>
            </p>
          </div>
        </div>
      </section>

      <section className="dashboard-overlap-grid dashboard-two-column-layout">
        <div className="dashboard-left-stack">
          <Card className="project-info-panel dashboard-floating-card">
            <div className="project-info-header">
              <h2>Project Information</h2>
              <svg className="project-info-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M9 3a2 2 0 0 0-2 2v2H5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3v-9a3 3 0 0 0-3-3h-2V5a2 2 0 0 0-2-2H9Zm0 2h6v2H9V5Z" />
              </svg>
            </div>
            <div className="project-info-body compact-info-body">
              {projectLoading && <p className="empty-note">Loading project information...</p>}
              {projectError && <p className="empty-note">{projectError}</p>}
              {!projectLoading && !projectError && !projectInformation && (
                <p className="empty-note">No project has been confirmed yet.</p>
              )}
              {!projectLoading && !projectError && projectInformation && (
                <>
                  <div>
                    <span>Supervisor</span>
                    <span className="info-value-muted">{projectInformation.supervisor_name}</span>
                  </div>
                  <div>
                    <span>Project Title</span>
                    <span className="info-value-muted">{projectInformation.project_title}</span>
                  </div>
                  <div>
                    <span>Monitoring Panel</span>
                    {projectInformation.panel_one_name && projectInformation.panel_two_name ? (
                      <ul>
                        <li>{projectInformation.panel_one_name}</li>
                        <li>{projectInformation.panel_two_name}</li>
                      </ul>
                    ) : (
                      <span className="info-value-muted">Not published yet</span>
                    )}
                  </div>
                  <div>
                    <span>Viva Panel</span>
                    {projectInformation.panel_one_name && projectInformation.panel_two_name ? (
                      <ul>
                        <li>{projectInformation.panel_one_name}</li>
                        <li>{projectInformation.panel_two_name}</li>
                      </ul>
                    ) : (
                      <span className="info-value-muted">Not published yet</span>
                    )}
                  </div>
                </>
              )}
            </div>
          </Card>

          <Card className="deadline-panel dashboard-floating-card">
            <div className="deadline-panel-header">
              <h2>Important Deadlines</h2>
             
            </div>
            <div className="dashboard-deadline-list">
              {deadlineEvents.map((deadline) => (
                <div key={deadline.id} className="dashboard-deadline-row">
                  <div>
                    <strong>{deadline.title}</strong>
                    <span>{formatMalaysiaTime(deadline.activity_id === 'general' ? (deadline.closes_at || deadline.deadline_date) : (getPolicy(deadline.activity_id).closes_at || deadline.closes_at || deadline.deadline_date))}</span>
                    {deadline.submission_status && <small>Your submission: {deadline.submission_status}</small>}
                  </div>
                  <StatusPill status={deadline.activity_id === 'general' ? livePolicyState(deadline).status : getPolicy(deadline.activity_id).status} />
                </div>
              ))}
              {deadlinesLoading && <p className="empty-note">Loading deadlines...</p>}
              {deadlinesError && <p className="empty-note">{deadlinesError}</p>}
              {!deadlinesLoading && !deadlinesError && deadlineEvents.length === 0 && (
                <p className="empty-note">No deadline has been scheduled yet.</p>
              )}
            </div>
          </Card>

          <div className="dashboard-mini-grid dashboard-mini-grid-two">
            <Card className="dashboard-mini-card">
              <span>Profile Completion</span>
              <strong>86%</strong>
              <p>Documents verified</p>
              <button className="ghost-btn small" onClick={() => setCurrentPage('profile')}>View profile</button>
            </Card>
            <Card className="dashboard-mini-card">
              <span>Ranked Projects</span>
              <strong>3 / 5</strong>
              <p>Draft saved</p>
              <button className="ghost-btn small" onClick={() => setCurrentPage('applicationPath')}>Open application</button>
            </Card>
          </div>
        </div>

        <div className="dashboard-right-stack">
          <Card className="announcement-panel dashboard-floating-card">
            <div className="announcement-header">
              <div>
                <h2>Announcements</h2>
                <p>Announcement related to me</p>
              </div>
              <button className="secondary-btn small">Latest Announcement</button>
            </div>

            <div className="announcement-content">
              <div className="announcement-meta-row">
                <span>Date</span>
                <span>Announcements</span>
              </div>
              {announcementsLoading && <p className="empty-note">Loading announcements...</p>}
              {announcementsError && <div className="form-alert error">{announcementsError}</div>}
              {latestAnnouncements.map((announcement) => (
                <div className="announcement-list-row" key={announcement.id}>
                  <time className="announcement-date-card" dateTime={announcement.created_at || undefined}>
                    <span className="announcement-date-label">{formatAnnouncementDate(announcement.created_at)}</span>
                    <span className="announcement-clock-line">
                      {formatAnnouncementDate(announcement.created_at, true)}
                    </span>
                  </time>
                  <article className="announcement-message">
                    <span className="announcement-audience-badge">
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="7" r="3" />
                        <circle cx="5" cy="8" r="2.5" />
                        <circle cx="19" cy="8" r="2.5" />
                        <path d="M7 20v-3a5 5 0 0 1 10 0v3H7ZM1 18v-2a4 4 0 0 1 5.6-3.7A7 7 0 0 0 5 17v1H1Zm18 0v-1a7 7 0 0 0-1.6-4.7A4 4 0 0 1 23 16v2h-4Z" />
                      </svg>
                      {announcement.audience}
                    </span>
                    <h3>{announcement.title}</h3>
                    <p>{announcement.message}</p>
                  </article>
                </div>
              ))}
              {!announcementsLoading && !announcementsError && latestAnnouncements.length === 0 && (
                <p className="empty-note">No announcement is available for you yet.</p>
              )}
            </div>
          </Card>

          <Card className="simple-matches-card dashboard-floating-card">
            <div className="simple-section-heading">
              <div>
                <h2>Top project matches</h2>
              </div>
              <button className="secondary-btn small" onClick={() => setCurrentPage('browse')}>View all</button>
            </div>

            <div className="simple-match-list compact-match-list one-column-match-list">
              {simpleMatches.map((project) => (
                <button key={project.id} className="simple-match-row" onClick={() => setCurrentPage('browse')}>
                  <div>
                    <strong>{project.title}</strong>
                    <span>{project.supervisor}</span>
                  </div>
                  <div className="simple-match-score">
                    <strong>{project.suitability}%</strong>
                    <span>Suitability</span>
                  </div>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
}

function ProjectCard({ project, setCurrentPage }) {
  return (
    <article className="project-card inline-card">
      <div className="card-topline">
        <StatusPill status={project.status} />
        <span>{project.id}</span>
      </div>
      <h3>{project.title}</h3>
      <p>{project.description}</p>
      <div className="tag-row">{project.requiredSkills.map((skill) => <span key={skill}>{skill}</span>)}</div>
      <div className="project-meta">
        <span>{project.supervisor}</span>
        <span>{project.area}</span>
      </div>
      <div className="card-footer">
        <span>No of Student {project.allocated}/{project.quota}</span>
        <strong>{project.suitability}% suitability</strong>
      </div>
      <button className="secondary-btn full" onClick={() => setCurrentPage('browse')}>View details</button>
    </article>
  );
}

const projectCategories = [
  'Software Engineering',
  'Computer System & Network',
  'Artificial Intelligence',
  'Information System',
  'Multimedia',
];

const APPROVED_TITLES_CACHE_KEY = 'studentApprovedTitlesCache';
const SUITABILITY_CACHE_KEY = 'studentSuitabilityCacheExperienceV1';
const RANKINGS_CACHE_KEY = 'studentRankingsCache';
const RANKING_DRAFT_CACHE_KEY = 'studentRankingDraftCache';
const PENDING_RANKING_CHOICE_CACHE_KEY = 'studentPendingRankingChoice';

function readSessionCache(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeSessionCache(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore cache error
  }
}

function readLocalCache(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore cache error
  }
}

function removeLocalCache(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore cache error
  }
}

function getStudentScopedCacheKey(key, currentUser) {
  const userKey = currentUser?.id || currentUser?.email || 'anonymous';
  return `${key}:${userKey}`;
}

function isSameTitleId(left, right) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);

  return (
    String(left) === String(right) ||
    (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber === rightNumber)
  );
}

function isValidPendingRankingChoice(choice) {
  const rank = Number(choice?.choice);
  const titleId = choice?.fyp_title_id;

  return Number.isInteger(rank) && rank >= 1 && rank <= 5 && titleId !== undefined && titleId !== null && titleId !== '';
}

function mergeRankingsWithChoice(rankings, choice) {
  const baseRankings = Array.isArray(rankings) ? rankings : [];

  if (!isValidPendingRankingChoice(choice)) {
    return baseRankings;
  }

  const rank = Number(choice.choice);
  const titleId = choice.fyp_title_id;
  const nextRankings = baseRankings.filter(
    (ranking) => Number(ranking.rank_position) !== rank && !isSameTitleId(ranking.fyp_title_id, titleId)
  );

  return [
    ...nextRankings,
    { rank_position: rank, fyp_title_id: titleId },
  ].sort((left, right) => Number(left.rank_position) - Number(right.rank_position));
}

function buildChoicesFromRankings(rankings, titles) {
  const savedChoices = ['', '', '', '', ''];

  rankings.forEach((ranking) => {
    const index = Number(ranking.rank_position) - 1;
    const matchedProject = titles.find((project) => isSameTitleId(project.id, ranking.fyp_title_id));

    if (index >= 0 && index < 5 && matchedProject) {
      savedChoices[index] = matchedProject.title;
    }
  });

  return savedChoices;
}

function getPendingRankingMessage(choice) {
  return `Title added to Choice ${choice.choice}!`;
}

function buildSuitabilityMap(data) {
  const resultMap = {};

  data.forEach((item) => {
    resultMap[item.project_id] = item;
  });

  return resultMap;
}

function getProjectCategory(project) {
  if (['Artificial Intelligence', 'Natural Language Processing', 'Decision Support'].includes(project.area)) {
    return 'Artificial Intelligence';
  }
  if (['Data Engineering', 'Dashboard Analytics', 'Computer System & Network', 'Network Systems', 'Cybersecurity'].includes(project.area)) {
    return 'Computer System & Network';
  }
  if (['Communication Systems', 'Information System', 'Academic Information System', 'Management Information System'].includes(project.area)) {
    return 'Information System';
  }
  if (['Multimedia', 'AR/VR', 'Educational Multimedia'].includes(project.area)) {
    return 'Multimedia';
  }
  if (['Collaboration Systems', 'Software Engineering'].includes(project.area)) {
    return 'Software Engineering';
  }

  const normalizedArea = normalizeDepartment(project.area);
  const matchingDepartment = projectCategories.find(
    (category) => normalizeDepartment(category) === normalizedArea
  );

  if (matchingDepartment) {
    return matchingDepartment;
  }

  return project.area || 'Software Engineering';
}

function getPotentialCollaborators(project) {
  return project.collaborators && project.collaborators.length
    ? project.collaborators
    : ['FSKTM Academic Project Committee'];
}

function getSuitabilityComponentList(componentScores) {
  if (!componentScores) return [];

  return [
    componentScores.required_skills,
    componentScores.preferred_skills,
    componentScores.tools,
    componentScores.courses,
    componentScores.semantic_context,
    componentScores.final_suitability,
  ].filter(Boolean);
}

export function BrowseProjects({ setCurrentPage }) {
  const [query, setQuery] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [projectPage, setProjectPage] = useState(1);
  const [selectedCategory, setSelectedCategory] = useState('Software Engineering');
  const [selectedSupervisor, setSelectedSupervisor] = useState('All');
  const [detailProject, setDetailProject] = useState(null);
  const [approvedProjects, setApprovedProjects] = useState([]);
  const [suitabilityResults, setSuitabilityResults] = useState({});
  const [rankingDialogProject, setRankingDialogProject] = useState(null);
  const [studentProgramme, setStudentProgramme] = useState('');

  const projectsWithSuitability = useMemo(() => approvedProjects.map((project) => {
  const result = suitabilityResults[project.id];

  return {
    ...project,
    suitability: result?.suitability_score ?? 0,
    semanticScore: result?.semantic_score ?? 0,
    componentScores: result?.component_scores || null,
    matchExplanation: result?.explanation || [],
  };
}), [approvedProjects, suitabilityResults]);

const supervisors = useMemo(
  () => ['All', ...Array.from(new Set(projectsWithSuitability
    .filter((project) => getProjectCategory(project) === selectedCategory)
    .map((project) => project.supervisor)))],
  [projectsWithSuitability, selectedCategory]
);

const filtered = useMemo(() => projectsWithSuitability.filter((project) => {
  const category = getProjectCategory(project);
  const searchText = `${project.title} ${project.supervisor} ${project.requiredSkills.join(' ')} ${project.preferredSkills.join(' ')} ${project.prerequisites.join(' ')} ${project.tools.join(' ')}`.toLowerCase();
  const matchesQuery = searchText.includes(query.toLowerCase().trim());
  const matchesSupervisor = selectedSupervisor === 'All' || project.supervisor === selectedSupervisor;

  return category === selectedCategory && matchesQuery && matchesSupervisor;
}), [projectsWithSuitability, query, selectedCategory, selectedSupervisor]);

const projectPageCount = Math.max(1, Math.ceil(filtered.length / entriesPerPage));
const activeProjectPage = Math.min(projectPage, projectPageCount);
const projectPageStart = (activeProjectPage - 1) * entriesPerPage;
const visibleProjects = filtered.slice(projectPageStart, projectPageStart + entriesPerPage);

useEffect(() => {
  setProjectPage(1);
}, [query, selectedCategory, selectedSupervisor, entriesPerPage]);

  function convertApprovedTitle(title) {
  return {
    id: title.id,
    title: title.title,
    supervisor: title.lecturer_name || 'Unknown Lecturer',

    // For now, use Software Engineering because your lecturer create form
    // does not have project area field yet.
    area: title.department || 'Software Engineering',

    status: title.allocated_count >= title.quota ? 'Full' : 'Open',
    allocated: title.allocated_count || 0,
    studentNames: title.student_names || [],
    quota: title.quota || 2,

    requiredSkills: title.required_skills
      ? title.required_skills.split(',').map((item) => item.trim()).filter(Boolean)
      : [],

    preferredSkills: title.preferred_skills
      ? title.preferred_skills.split(',').map((item) => item.trim()).filter(Boolean)
      : [],

    tools: title.tools
      ? title.tools.split(',').map((item) => item.trim()).filter(Boolean)
      : [],

    prerequisites: title.prerequisite_courses
      ? title.prerequisite_courses.split(',').map((item) => item.trim()).filter(Boolean)
      : [],

    collaborators: title.potential_collaborator
      ? title.potential_collaborator.split(',').map((item) => item.trim()).filter(Boolean)
      : [],

    description: title.description || '-',
    outcome: title.expected_outcome || '-',

    // Temporary score until matching/suitability module is connected.
    suitability: 0,
matchExplanation: [],
semanticScore: 0,
  };
}

async function loadApprovedProjects() {
  const cachedTitles = readSessionCache(APPROVED_TITLES_CACHE_KEY, []);

  if (cachedTitles.length > 0) {
    const converted = cachedTitles.map(convertApprovedTitle);
    setApprovedProjects(converted);
  }

  try {
    const data = await fypTitleApi.getApprovedTitlesForStudent();

    writeSessionCache(APPROVED_TITLES_CACHE_KEY, data);

    const converted = data.map(convertApprovedTitle);
    setApprovedProjects(converted);
  } catch (error) {
    alert(error.message || 'Failed to load approved FYP titles.');
  }
}

async function loadSuitabilityResults() {
  const cachedSuitability = readSessionCache(SUITABILITY_CACHE_KEY, null);

  if (cachedSuitability) {
    setSuitabilityResults(cachedSuitability);
  }

  try {
    const data = await suitabilityApi.getMyProjectSuitability();
    const resultMap = buildSuitabilityMap(data);

    writeSessionCache(SUITABILITY_CACHE_KEY, resultMap);
    setSuitabilityResults(resultMap);
  } catch (error) {
    console.error('Failed to load suitability results:', error);
  }
}

async function loadStudentProgramme() {
  try {
    const profile = await studentProfileApi.getMyProfile();
    setStudentProgramme(profile.programme || '');
  } catch (error) {
    console.error('Failed to load student programme:', error);
    setStudentProgramme('');
  }
}

useEffect(() => {
  loadApprovedProjects();
  loadSuitabilityResults();
  loadStudentProgramme();
}, []);

  function isProjectAllowedForRanking(project) {
    if (!project || !studentProgramme) return false;

    return normalizeDepartment(project.area) === normalizeDepartment(studentProgramme);
  }

  function closeRankingChoiceDialog() {
    setRankingDialogProject(null);
  }

  function handleRankingChoice(choice) {
    if (!rankingDialogProject || !isProjectAllowedForRanking(rankingDialogProject)) {
      setRankingDialogProject(null);
      return;
    }

    const pendingChoice = {
      choice,
      fyp_title_id: rankingDialogProject.id,
      title: rankingDialogProject.title,
    };
    const currentRankings = readSessionCache(RANKINGS_CACHE_KEY, []);
    const nextRankings = mergeRankingsWithChoice(currentRankings, pendingChoice);

    writeSessionCache(RANKINGS_CACHE_KEY, nextRankings);
    writeSessionCache(PENDING_RANKING_CHOICE_CACHE_KEY, pendingChoice);
    setRankingDialogProject(null);
    setCurrentPage('ranking');
  }

  

  if (detailProject) {
    const collaborators = getPotentialCollaborators(detailProject);
    const canAddDetailProjectToRanking = isProjectAllowedForRanking(detailProject);
    const titleWords = detailProject.title.trim().split(/\s+/);
    const lastTitleWord = titleWords.pop();

    return (
      <div className="project-browser-page student-project-detail-page">
        <section className="project-browser-hero compact-project-hero student-project-detail-hero">
          <div className="project-browser-hero-inner">
            <div className="hero-title-inline">
              <h1>Project Details</h1>
            </div>
            <span><Breadcrumb>Project • Project Details</Breadcrumb></span>
            <div className="hero-back-row">
              <button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={() => setDetailProject(null)}>←</button>
            </div>
          </div>
        </section>

        <section className="project-details-wrap">
          <Card className="project-details-card">
            <div className="project-detail-title-row">
              <h2>
                {titleWords.length > 0 && `${titleWords.join(' ')} `}
                <span className="project-detail-title-end">
                  {lastTitleWord}
                  <span className="project-detail-badges">
                    <StatusPill status={detailProject.status} />
                    <span className="project-match-badge">{detailProject.suitability}% match</span>
                  </span>
                </span>
              </h2>
            </div>

            <div className="detail-grid clean-detail-grid student-project-detail-grid">
              <div className="supervisor-detail-row"><span>Supervisor</span><strong>{detailProject.supervisor}</strong></div>
              <div><span>No of Student</span><strong>{detailProject.allocated}/{detailProject.quota}</strong></div>
              <div><span>Student Name</span><strong>{detailProject.studentNames.length ? detailProject.studentNames.join(', ') : 'Not assigned'}</strong></div>
              <div><span>Potential Collaborators</span><strong>{collaborators.join(', ')}</strong></div>
            </div>

            <SectionTitle title="Requirements" />
            <div className="requirement-grid">
              <div><strong>Required skills</strong><div className="tag-row">{detailProject.requiredSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>
              <div><strong>Preferred skills</strong><div className="tag-row muted-tags">{detailProject.preferredSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>
              <div><strong>Prerequisite courses</strong><ul>{detailProject.prerequisites.map((course) => <li key={course}>{course}</li>)}</ul></div>
              <div><strong>Tools</strong><ul>{detailProject.tools.map((tool) => <li key={tool}>{tool}</li>)}</ul></div>
            </div>

            <div className="project-description-grid">
              <div className="description-box description-bottom-box">
                <strong>Description</strong>
                <p>{detailProject.description}</p>
              </div>
              <div className="description-box description-bottom-box">
                <strong>Expected outcome</strong>
                <p>{detailProject.outcome}</p>
              </div>
            </div>

            {getSuitabilityComponentList(detailProject.componentScores).length > 0 && (
              <div className="student-detail-suitability-section">
                {getSuitabilityComponentList(detailProject.componentScores).length > 0 && (
                  <div className="student-suitability-components">
                    {getSuitabilityComponentList(detailProject.componentScores).map((component) => (
                      <div key={component.label}>
                        <div className="suitability-score-summary">
                          {component.label === 'Final suitability' ? (
                            <strong className="final-suitability-line">Final suitability: {component.score}%</strong>
                          ) : (
                            <>
                              <span>{component.label}</span>
                              <strong>{component.score == null ? 'Not assessed' : `${component.score}%`}</strong>
                            </>
                          )}
                        </div>
                        <div className="suitability-score-meta">
                        {'total_count' in component && (
                          <small>
                            {component.total_count > 0
                              ? `Requirement items: ${component.matched_count}/${component.total_count}`
                              : 'No requirement listed'}
                          </small>
                        )}
                        {'dynamic_weight' in component && component.label !== 'Final suitability' && (
                          <small>Dynamic weight: {component.dynamic_weight}%</small>
                        )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {canAddDetailProjectToRanking && (
              <div className="sticky-actions align-right">
                <button type="button" className="primary-btn" onClick={() => setRankingDialogProject(detailProject)}>Add to ranking</button>
              </div>
            )}
            {!canAddDetailProjectToRanking && (
              <div className="form-alert info">
                View only. You can rank FYP titles from your own department only.
              </div>
            )}
          </Card>
        </section>

        {rankingDialogProject && (
          <div className="ranking-choice-modal-backdrop" role="presentation" onMouseDown={closeRankingChoiceDialog}>
            <div
              className="ranking-choice-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ranking-choice-modal-title"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button type="button" className="ranking-choice-close" aria-label="Close" onClick={closeRankingChoiceDialog}>X</button>
              <span className="ranking-choice-eyebrow">Add to ranking</span>
              <h2 id="ranking-choice-modal-title">{rankingDialogProject.title}</h2>
              <p>Do you want to add this title to which choice in your list?</p>
              <div className="ranking-choice-buttons">
                {[1, 2, 3, 4, 5].map((choice) => (
                  <button
                    type="button"
                    key={choice}
                    className="ranking-choice-number-btn"
                    onClick={() => handleRankingChoice(choice)}
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="project-browser-page">
      <section className="project-browser-hero student-projects-image-hero">
        <div className="project-browser-hero-inner">
          <h1>Project</h1>
          <span><Breadcrumb>Project • Project List</Breadcrumb></span>
        </div>
      </section>

      <section className="project-browser-content">
        <Card className="project-category-card">
          {projectCategories.map((category) => (
            <button
              type="button"
              key={category}
              className={selectedCategory === category ? 'project-category-item active' : 'project-category-item'}
              onClick={() => {
                setSelectedCategory(category);
                setSelectedSupervisor('All');
              }}
            >
              <span className="category-icon project-category-icon"><ProjectCategoryIcon category={category} /></span>
              <strong>{category}</strong>
            </button>
          ))}
        </Card>

        <Card className="project-title-list-card">
          <div className="project-list-heading">
            <div>
              <h2>Project Title List</h2>
            </div>
          </div>

          <div className="project-table-toolbar project-browse-toolbar">
            <div className="entries-control">Show <select value={entriesPerPage} onChange={(event) => setEntriesPerPage(Number(event.target.value))} aria-label="Entries per page"><option>10</option><option>25</option><option>50</option><option>100</option></select> entries</div>
            <div className="project-list-filter-bar inline-filter-bar project-toolbar-filters">
              <Field label="Search: ">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="title, skills, tools"
                />
              </Field>
              <Field label="Supervisor: ">
                <select value={selectedSupervisor} onChange={(event) => setSelectedSupervisor(event.target.value)}>
                  {supervisors.map((supervisor) => <option key={supervisor}>{supervisor}</option>)}
                </select>
              </Field>
            </div>
          </div>

          <div className="project-table-wrap">
            <table className="project-title-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Title</th>
                  <th>Supervisor</th>
                  <th>No of Students</th>
                  <th>Suitability</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleProjects.map((project, index) => (
                  <tr key={project.id} onClick={() => setDetailProject(project)}>
                    <td>{projectPageStart + index + 1}</td>
                    <td className="project-list-title-cell">{project.title}{project.status === 'Full' && <> <Badge tone="purple">Full</Badge></>}</td>
                    <td>{project.supervisor}</td>
                    <td>{project.allocated} of {project.quota} student{project.quota > 1 ? 's' : ''}</td>
                    <td><span className="table-score-pill">{project.suitability}%</span></td>
                    <td>
                      <button type="button" className="table-icon-btn" onClick={(event) => { event.stopPropagation(); setDetailProject(project); }}>View</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan="6" className="empty-table-message">No project title found for this category.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 0 && (
            <div className="project-pagination">
              <span>Showing {projectPageStart + 1}–{projectPageStart + visibleProjects.length} of {filtered.length} projects</span>
              {projectPageCount > 1 && (
                <nav aria-label="Project list pages">
                  <button type="button" className="secondary-btn small" disabled={activeProjectPage === 1} onClick={() => setProjectPage(activeProjectPage - 1)}>Previous</button>
                  <span>Page {activeProjectPage} of {projectPageCount}</span>
                  <button type="button" className="secondary-btn small" disabled={activeProjectPage === projectPageCount} onClick={() => setProjectPage(activeProjectPage + 1)}>Next</button>
                </nav>
              )}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}


function PathwayLockOverlay() {
  return (
    <div className="pathway-lock-overlay">
      <div className="pathway-lock-badge">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Locked">
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          <rect x="5" y="10" width="14" height="11" rx="3" fill="#e2e8f0" />
          <circle cx="12" cy="15" r="1" fill="currentColor" stroke="none" />
          <path d="M12 16v2" />
        </svg>
      </div>
    </div>
  );
}

export function ApplicationPathwayPage({ setCurrentPage }) {
  const [pathwayLoading, setPathwayLoading] = useState(true);
  const [pathwayLock, setPathwayLock] = useState('');
  const [pathwayMessage, setPathwayMessage] = useState('');

  useEffect(() => {
    let isActive = true;

    async function loadSubmittedPathway() {
      try {
        setPathwayLoading(true);
        const [rankings, proposals] = await Promise.all([
          applicationApi.getMyRankings().catch(() => []),
          applicationApi.getMyOwnProposals().catch(() => []),
        ]);

        if (!isActive) return;

        const hasRanking = Array.isArray(rankings) && rankings.length > 0;
        const hasProposal = Array.isArray(proposals) && proposals.length > 0;

        if (hasRanking && hasProposal) {
          setPathwayLock('both');
          setPathwayMessage('Both pathways currently have submitted records. Please contact the coordinator before changing pathway.');
        } else if (hasRanking) {
          setPathwayLock('ranking');
          setPathwayMessage('');
        } else if (hasProposal) {
          setPathwayLock('proposal');
          setPathwayMessage('');
        } else {
          setPathwayLock('');
          setPathwayMessage('');
        }
      } finally {
        if (isActive) setPathwayLoading(false);
      }
    }

    loadSubmittedPathway();

    return () => {
      isActive = false;
    };
  }, []);

  const rankingBlocked = pathwayLoading || pathwayLock === 'proposal' || pathwayLock === 'both';
  const proposalBlocked = pathwayLoading || pathwayLock === 'ranking' || pathwayLock === 'both';

  return (
    <div className="application-flow-page student-application-pathway-page">
      <section className="project-browser-hero">
        <div className="project-browser-hero-inner">
          <h1>FYP Application</h1>
          <span><Breadcrumb>Application • Choose Pathway</Breadcrumb></span>
        </div>
      </section>

      <section className="portal-hero-content">
        <div className="section-intro">
          <h2>Choose your application pathway</h2>
          <p className="pathway-submission-note">Each student can only submit one pathway.</p>
        </div>

        {pathwayLoading && <div className="form-alert info">Checking submitted pathway...</div>}
        {!pathwayLoading && pathwayMessage && <div className="form-alert info">{pathwayMessage}</div>}

        <div className="pathway-choice-grid">
          <button
            type="button"
            className="pathway-choice-card"
            disabled={rankingBlocked}
            onClick={() => setCurrentPage('ranking')}
          >
            <span>Lecturer Titles</span>
            <strong>Rank up to 5 preferred FYP titles</strong>
            <small>Choose from approved projects published by lecturers.</small>
            {rankingBlocked && !pathwayLoading && <PathwayLockOverlay />}
          </button>

          <button
            type="button"
            className="pathway-choice-card"
            disabled={proposalBlocked}
            onClick={() => setCurrentPage('proposal')}
          >
            <span>Propose Own Title</span>
            <strong>Submit your own FYP title</strong>
            <small>Choose up to five different lecturers and submit one title to each lecturer.</small>
            {proposalBlocked && !pathwayLoading && <PathwayLockOverlay />}
          </button>
        </div>
      </section>
    </div>
  );
}
function normalizeDepartment(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^department of\s+/, '');

  if (normalized.includes('artificial intelligence')) return 'artificial intelligence';
  if (normalized.includes('multimedia')) return 'multimedia';
  if (normalized.includes('information system')) return 'information system';
  if (normalized.includes('computer system') || normalized.includes('network')) return 'computer system & network';
  if (normalized.includes('software engineering')) return 'software engineering';

  return normalized;
}

function filterAvailableTitlesByProgramme(titles, programme) {
  const studentProgramme = normalizeDepartment(programme);

  if (!studentProgramme) {
    return [];
  }

  return titles.filter((title) => {
    const titleDepartment = normalizeDepartment(
      title.department ||
      title.category ||
      title.project_area ||
      title.area
    );
    const allocatedCount = Number(title.allocated_count ?? 0);
    const quota = Number(title.quota ?? 1);

    return titleDepartment === studentProgramme && allocatedCount < quota;
  });
}


function formatProposalDisplayDate(value) {
  if (!value) return '';

  const parsedDate = new Date(value);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  return String(value);
}

function convertOwnProposalSubmission(proposal) {
  return {
    id: proposal.id,
    lecturerId: proposal.lecturer_user_id,
    lecturerName: proposal.lecturer_name || 'Not available',
    title: proposal.title,
    area: proposal.area || 'Not specified',
    collaborator: proposal.collaborator || 'Not specified',
    tools: proposal.tools || 'Not specified',
    description: proposal.description || '',
    outcome: proposal.outcome || '',
    status: proposal.status || 'Submitted',
    lecturerResponse: proposal.lecturer_response || '',
    submittedOn: formatProposalDisplayDate(proposal.submitted_at),
  };
}

function convertProposalLecturer(lecturer) {
  return {
    id: lecturer.id,
    name: lecturer.name,
    initials: lecturer.initials,
    department: lecturer.department,
    field: lecturer.field,
    email: lecturer.email,
    proposalQuota: lecturer.proposal_quota || 2,
    acceptedScope: lecturer.accepted_scope,
    expectedLevel: lecturer.expected_level,
    submissions: (lecturer.submissions || []).map((submission) => ({
      id: submission.id,
      studentId: submission.student_id,
      studentName: submission.student_name,
      title: submission.title,
      submittedAt: submission.submitted_at,
      submittedOn: formatProposalDisplayDate(submission.submitted_at),
      status: submission.status || 'Submitted',
    })),
    ownSubmission: lecturer.own_submission
      ? convertOwnProposalSubmission(lecturer.own_submission)
      : null,
  };
}

export function RankingPage({ setCurrentPage, confirmPathway, currentUser }) {
  const { getPolicy, refresh: refreshPolicies } = useActivityPolicies();
  const rankingPolicy = getPolicy('student_ranking');
  const [savedSubmission, setSavedSubmission] = useState(false);
  const [choices, setChoices] = useState(['', '', '', '', '']);
  const [rankingTitles, setRankingTitles] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [rankingPopupMessage, setRankingPopupMessage] = useState('');
  const [rankingError, setRankingError] = useState('');
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingBlockedByProposal, setRankingBlockedByProposal] = useState(false);
  const [profileMissingFields, setProfileMissingFields] = useState(null);
  const rankingDraftCacheKey = getStudentScopedCacheKey(RANKING_DRAFT_CACHE_KEY, currentUser);

  function getBlankRankingChoices() {
    return ['', '', '', '', ''];
  }

  function normalizeRankingChoices(value) {
    const source = Array.isArray(value) ? value : [];
    const normalized = source.slice(0, 5).map((choice) => (typeof choice === 'string' ? choice : ''));

    while (normalized.length < 5) {
      normalized.push('');
    }

    return normalized;
  }

  function hasRankingChoices(value) {
    return normalizeRankingChoices(value).some(Boolean);
  }

  function readRankingDraftChoices() {
    const cachedDraft = readLocalCache(rankingDraftCacheKey, null);
    return normalizeRankingChoices(Array.isArray(cachedDraft) ? cachedDraft : cachedDraft?.choices);
  }

  function saveRankingDraftChoices(nextChoices) {
    writeLocalCache(rankingDraftCacheKey, {
      choices: normalizeRankingChoices(nextChoices),
      savedAt: new Date().toISOString(),
    });
  }

  function filterChoicesByAvailableTitles(nextChoices, titles) {
    const availableTitles = new Set(titles.map((title) => title.title));

    return normalizeRankingChoices(nextChoices).map((choice) => (
      choice && availableTitles.has(choice) ? choice : ''
    ));
  }

  function applyPendingChoiceToChoices(baseChoices, pendingChoice, titles) {
    const nextChoices = normalizeRankingChoices(baseChoices);

    if (!isValidPendingRankingChoice(pendingChoice)) {
      return nextChoices;
    }

    const matchedTitle = titles.find((title) => isSameTitleId(title.id, pendingChoice.fyp_title_id));
    const choiceIndex = Number(pendingChoice.choice) - 1;

    if (!matchedTitle || choiceIndex < 0 || choiceIndex >= 5) {
      return nextChoices;
    }

    return nextChoices.map((choice, index) => {
      if (index === choiceIndex) {
        return matchedTitle.title;
      }

      return choice === matchedTitle.title ? '' : choice;
    });
  }

  function getDisplayChoices({ serverRankings, titles, pendingChoice }) {
    const draftChoices = filterChoicesByAvailableTitles(readRankingDraftChoices(), titles);
    const shouldUseDraft = hasRankingChoices(draftChoices);
    const serverChoices = serverRankings.length > 0
      ? buildChoicesFromRankings(serverRankings, titles)
      : getBlankRankingChoices();
    const nextChoices = applyPendingChoiceToChoices(
      shouldUseDraft ? draftChoices : serverChoices,
      pendingChoice,
      titles
    );

    return {
      choices: nextChoices,
      usesDraft: shouldUseDraft || isValidPendingRankingChoice(pendingChoice),
    };
  }

  function convertRankingTitle(title, suitabilityMap) {
    const suitability = suitabilityMap[title.id];

    return {
      id: title.id,
      title: title.title,
      supervisor:
        title.lecturer_name ||
        title.supervisor_name ||
        title.supervisor ||
        'Unknown Supervisor',
      area:
        title.department ||
        title.category ||
        'General',
      requiredSkills: title.required_skills
        ? title.required_skills.split(',').map((item) => item.trim()).filter(Boolean)
        : [],
      preferredSkills: title.preferred_skills
        ? title.preferred_skills.split(',').map((item) => item.trim()).filter(Boolean)
        : [],
      suitability:
        suitability?.suitability_score ??
        title.suitability ??
        0,
    };
  }

  async function loadRankingPageData() {
    const pendingRankingChoice = readSessionCache(PENDING_RANKING_CHOICE_CACHE_KEY, null);
    const hasPendingChoice = isValidPendingRankingChoice(pendingRankingChoice);

    try {
      setRankingError('');
      setRankingBlockedByProposal(false);

      const profile = await studentProfileApi.getMyProfile();
      setProfileMissingFields(profile.submission_missing_fields || []);
      const studentProgramme = profile.programme || '';

      if (!studentProgramme) {
        setRankingTitles([]);
        setChoices(readRankingDraftChoices());
        setSubmitted(false);
        setRankingError('Please update your programme in My Profile first.');
        return;
      }

      const cachedTitles = readSessionCache(APPROVED_TITLES_CACHE_KEY, []);
      const cachedSuitabilityMap = readSessionCache(SUITABILITY_CACHE_KEY, {});
      const cachedRankings = mergeRankingsWithChoice(
        readSessionCache(RANKINGS_CACHE_KEY, []),
        pendingRankingChoice
      );

      if (cachedTitles.length > 0) {
        const filteredCachedTitles = filterAvailableTitlesByProgramme(cachedTitles, studentProgramme);
        const convertedCachedTitles = filteredCachedTitles.map((title) =>
          convertRankingTitle(title, cachedSuitabilityMap)
        );
        const cachedDisplay = getDisplayChoices({
          serverRankings: cachedRankings,
          titles: convertedCachedTitles,
          pendingChoice: pendingRankingChoice,
        });

        setRankingTitles(convertedCachedTitles);
        setChoices(cachedDisplay.choices);
        setSubmitted(!cachedDisplay.usesDraft && cachedRankings.length > 0);
      } else if (hasRankingChoices(readRankingDraftChoices())) {
        setChoices(readRankingDraftChoices());
        setSubmitted(false);
      }

      const existingOwnProposals = await applicationApi.getMyOwnProposals();
      if (Array.isArray(existingOwnProposals) && existingOwnProposals.length > 0) {
        setRankingBlockedByProposal(true);
        setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
        setRankingTitles([]);
        setChoices(Array(5).fill(''));
        setSubmitted(false);
        return;
      }

      const approvedTitles = await fypTitleApi.getApprovedTitlesForStudent();
      writeSessionCache(APPROVED_TITLES_CACHE_KEY, approvedTitles);

      const filteredApprovedTitles = filterAvailableTitlesByProgramme(approvedTitles, studentProgramme);
      const convertedTitles = filteredApprovedTitles.map((title) =>
        convertRankingTitle(title, cachedSuitabilityMap)
      );

      setRankingTitles(convertedTitles);

      const serverRankings = await applicationApi.getMyRankings();
      const safeServerRankings = Array.isArray(serverRankings) ? serverRankings : [];
      setSavedSubmission(safeServerRankings.length > 0);
      const savedRankings = mergeRankingsWithChoice(safeServerRankings, pendingRankingChoice);
      const display = getDisplayChoices({
        serverRankings: savedRankings,
        titles: convertedTitles,
        pendingChoice: pendingRankingChoice,
      });

      writeSessionCache(RANKINGS_CACHE_KEY, savedRankings);
      setChoices(display.choices);
      setSubmitted(!display.usesDraft && safeServerRankings.length > 0);

      if (hasPendingChoice) {
        saveRankingDraftChoices(display.choices);
        setRankingPopupMessage(getPendingRankingMessage(pendingRankingChoice));
      }

      suitabilityApi.getMyProjectSuitability()
        .then((suitabilityResults) => {
          const suitabilityMap = buildSuitabilityMap(suitabilityResults);

          writeSessionCache(SUITABILITY_CACHE_KEY, suitabilityMap);

          const updatedTitles = filteredApprovedTitles.map((title) =>
            convertRankingTitle(title, suitabilityMap)
          );

          setRankingTitles(updatedTitles);
        })
        .catch((error) => {
          console.error('Failed to load suitability scores:', error);
        });
    } catch (error) {
      setProfileMissingFields(null);
      setRankingError(error.message || 'Failed to load ranking page data.');
    } finally {
      if (hasPendingChoice) {
        sessionStorage.removeItem(PENDING_RANKING_CHOICE_CACHE_KEY);
      }
    }
  }

  useEffect(() => {
    loadRankingPageData();
  }, [rankingDraftCacheKey]);

  const selectedTitles = choices.filter(Boolean);
  const hasDuplicate = new Set(selectedTitles).size !== selectedTitles.length;
  const canSubmit = selectedTitles.length >= 1 && !hasDuplicate && profileMissingFields?.length === 0 && rankingPolicy.can_submit;

  function updateChoice(index, title) {
    setRankingPopupMessage('');
    setRankingError('');
    setSubmitted(false);

    setChoices((current) => {
      if (title && current.some((item, itemIndex) => itemIndex !== index && item === title)) {
        setRankingError('Duplicate FYP titles are not allowed.');
        return current;
      }

      const next = [...current];
      next[index] = title;
      return next;
    });
  }

  function handleSaveDraft() {
    setRankingPopupMessage('');
    setRankingError('');

    if (rankingBlockedByProposal) {
      setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
      return;
    }
    saveRankingDraftChoices(choices);
    setSubmitted(false);
    setRankingPopupMessage('Draft saved successfully.');
  }

  async function handleSubmitFinalRanking() {
    try {
      setRankingPopupMessage('');
      setRankingError('');

      if (rankingBlockedByProposal) {
        setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
        return;
      }

      if (!canSubmit) {
        setRankingError(profileMissingFields?.length
          ? `Complete My Profile before submitting: ${profileMissingFields.join(', ')}.`
          : 'Please select at least 1 FYP title.');
        return;
      }

      const rankedTitleIds = choices.filter(Boolean).map((title) => {
        const project = rankingTitles.find((item) => item.title === title);
        return project ? Number(project.id) : null;
      });

      if (rankedTitleIds.some((id) => !id)) {
        setRankingError('Some selected titles are invalid. Please select again.');
        return;
      }

      if (new Set(rankedTitleIds).size !== rankedTitleIds.length) {
        setRankingError('Duplicate FYP titles are not allowed.');
        return;
      }

      setRankingLoading(true);

      const currentProfile = await studentProfileApi.getMyProfile();
      const missingFields = currentProfile.submission_missing_fields || [];
      setProfileMissingFields(missingFields);
      if (missingFields.length) {
        setRankingError(`Complete My Profile before submitting: ${missingFields.join(', ')}.`);
        return;
      }

      await applicationApi.submitMyRankings(rankedTitleIds);
      removeLocalCache(rankingDraftCacheKey);
      confirmPathway?.('ranking');

      setSubmitted(true);
      await loadRankingPageData();
      setRankingPopupMessage('Submitted successfully.');
    } catch (error) {
      setRankingError(error.message || 'Failed to submit ranking.');
      await refreshPolicies();
    } finally {
      setRankingLoading(false);
    }
  }

  async function withdrawRanking() {
    if (!rankingPolicy.can_submit || !window.confirm('Withdraw your submitted preference list?')) return;
    setRankingLoading(true);
    try {
      await applicationApi.deleteMyRankings();
      setSavedSubmission(false);
      setSubmitted(false);
      writeSessionCache(RANKINGS_CACHE_KEY, []);
      setRankingPopupMessage('Ranking withdrawn successfully.');
    } catch (withdrawError) {
      setRankingError(withdrawError.message || 'Failed to withdraw ranking.');
      await refreshPolicies();
    } finally { setRankingLoading(false); }
  }

  return (
    <div className="ranking-clean-page ranking-hero-page">
      <section className="project-browser-hero compact-project-hero ranking-page-hero">
        <div className="project-browser-hero-inner">
          <div className="hero-title-inline">
            <h1>Rank your preferred FYP titles</h1>
          </div>

          <span><Breadcrumb>Application • Ranking</Breadcrumb></span>


          <div className="hero-back-row">
            <button
              type="button"
              className="secondary-btn back-inline-btn back-only-btn"
              onClick={() => setCurrentPage('applicationPath')}
            >
              ←
            </button>
          </div>
        </div>
      </section>

      <section className={`portal-hero-content ranking-page-content${rankingBlockedByProposal ? ' ranking-page-content-locked' : ''}`}>
        <ActivityDeadlineNotice policy={rankingPolicy} submissionStatus={savedSubmission ? 'Submitted' : 'Not submitted'} />
        {savedSubmission && <button type="button" className="secondary-btn" disabled={!rankingPolicy.can_submit || rankingLoading} onClick={withdrawRanking}>Withdraw ranking</button>}
        {rankingError && (
          <div className="form-alert error">
            {rankingError}
          </div>
        )}

        {profileMissingFields?.length > 0 && !rankingBlockedByProposal && (
          <div className="form-alert error">
            Complete My Profile before submitting: {profileMissingFields.join(', ')}.{' '}
            <button type="button" className="ghost-btn small" onClick={() => setCurrentPage('profile')}>Open My Profile</button>
          </div>
        )}

        {!rankingBlockedByProposal && <Card className="preference-card">
          <div className="preference-heading">
            <div>
              <h2>Preference list</h2>
            </div>

            <Badge tone={canSubmit ? 'green' : 'amber'}>
              {canSubmit ? 'Ready to submit' : 'Incomplete'}
            </Badge>
          </div>

          <>
            <div className="preference-choice-heading"><span>Choice</span><span>Title</span></div>
            {[0, 1, 2, 3, 4].map((index) => (
              <PreferenceSelect
                key={index}
                label={`Choice ${index + 1}`}
                value={choices[index]}
                options={rankingTitles}
                selectedTitles={selectedTitles}
                onChange={(title) => updateChoice(index, title)}
              />
            ))}
          </>

          <div className="sticky-actions align-right">
            <button
              type="button"
              className="secondary-btn"
              onClick={handleSaveDraft}
            >
              Save Draft
            </button>

            <button
              type="button"
              className="primary-btn"
              disabled={!canSubmit || rankingLoading || rankingBlockedByProposal}
              onClick={handleSubmitFinalRanking}
            >
              {rankingLoading ? 'Submitting...' : 'Submit'}
            </button>
          </div>
        </Card>}
      </section>

      {rankingPopupMessage && (
        <div className="ranking-choice-modal-backdrop" role="presentation" onMouseDown={() => setRankingPopupMessage('')}>
          <div
            className="ranking-choice-modal ranking-feedback-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ranking-feedback-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button type="button" className="ranking-choice-close" aria-label="Close" onClick={() => setRankingPopupMessage('')}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <svg className="ranking-success-icon" viewBox="0 0 160 100" fill="none" aria-hidden="true">
              <circle cx="80" cy="50" r="38" fill="#e4f8e9" />
              <path d="m66 50 10 10 22-22" stroke="#25bf5b" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m22 33 8 6M17 54h9m-3 22 8-6m99-31 8-6m-4 21h9m-13 16 8 6" stroke="#25bf5b" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <h2 id="ranking-feedback-modal-title">{rankingPopupMessage}</h2>
            {rankingPopupMessage.startsWith('Title added to Choice ') && (
              <p>Review and submit your ranking to confirm the changes.</p>
            )}
            <div className="ranking-feedback-actions">
              <button type="button" className="primary-btn" onClick={() => setRankingPopupMessage('')}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function PreferenceSelect({ label, value, options, selectedTitles, onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef(null);

  const selectedProject = options.find((project) => project.title === value);

  const filteredOptions = options.filter((project) => {
    const text = `${project.title} ${project.supervisor}`.toLowerCase();
    return text.includes(search.toLowerCase().trim());
  });

  useEffect(() => {
    if (!isOpen) return undefined;

    function handleOutsideClick(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  function openMenu() {
    setSearch('');
    setIsOpen(true);
  }

  function selectProject(title) {
    onChange(title);
    setSearch('');
    setIsOpen(false);
  }

  return (
    <div className="preference-field" ref={dropdownRef}>
      <label>{label.replace('Choice ', '')}</label>

      <button
        type="button"
        className={isOpen ? 'preference-control open' : 'preference-control'}
        aria-label={`${label}: ${value || 'Select project title'}`}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
      >
        <div className="preference-title-line">
          <span>{value || 'Select project title'}</span>
          {selectedProject && <span className="preference-score-tag">{selectedProject.suitability}%</span>}
        </div>
        <small>
          {selectedProject
            ? selectedProject.supervisor
            : 'Click to search and choose a project'}
        </small>
        <b>▾</b>
      </button>

      {isOpen && (
        <div className="preference-menu">
          <div className="preference-search-box">
            <input
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search project title or supervisor..."
              aria-label={`Search ${label}`}
            />
            <span>{filteredOptions.length} topic{filteredOptions.length === 1 ? '' : 's'} found</span>
          </div>

          <div className="preference-options-list">
            {filteredOptions.length === 0 && <div className="preference-empty">No matching project title found.</div>}
            {filteredOptions.map((project) => {
              const isUsed = selectedTitles.includes(project.title) && project.title !== value;
              return (
                <button
                  type="button"
                  key={project.id}
                  className={isUsed ? 'preference-option disabled' : 'preference-option'}
                  disabled={isUsed}
                  onClick={() => selectProject(project.title)}
                >
                  <div className="preference-title-line">
                    <span>{project.title}</span>
                    <span className="preference-score-tag">{project.suitability}%</span>
                  </div>
                  <small>{project.supervisor}</small>
                  {isUsed && <em>Already selected in another choice</em>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProfileDocuments({ currentUser }) {
  const fileInputRef = useRef(null);
  const profilePictureInputRef = useRef(null);
  const technicalSkillsRef = useRef(null);
  const completedCoursesRef = useRef(null);

  const programmeOptions = [
    'Software Engineering',
    'Computer System & Network',
    'Artificial Intelligence',
    'Information System',
    'Multimedia',
  ];

  

 

  function formatCommaTextToLines(value) {
  if (!value) return '';
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .join('\n');
}



function formatLinesToCommaText(value) {
  if (!value) return '';
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
    .join(', ');
}

function autoResizeTextarea(textarea) {
  if (!textarea) return;

  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}
  const [profileForm, setProfileForm] = useState({
    full_name: '',
    matric_number: '',
    programme: '',
    cgpa: '',
    email: '',
    tools_proficiency: '',
    technical_skills: '',
    completed_courses: '',
    project_experience: '',
  });

  const [aiSummary, setAiSummary] = useState('');
  const [documents, setDocuments] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [profilePictureUrl, setProfilePictureUrl] = useState(currentUser?.profile_picture_url || '');
  const [selectedProfilePicture, setSelectedProfilePicture] = useState(null);
  const [profilePicturePreview, setProfilePicturePreview] = useState('');
  const [isProfilePictureViewerOpen, setIsProfilePictureViewerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingProfilePicture, setIsUploadingProfilePicture] = useState(false);
  const [isRemovingProfilePicture, setIsRemovingProfilePicture] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [profileMissingFields, setProfileMissingFields] = useState([]);

  useEffect(() => {
    loadProfile();
    loadDocuments();
  }, []);

  useEffect(() => {
    if (!selectedProfilePicture) {
      setProfilePictureUrl(currentUser?.profile_picture_url || '');
    }
  }, [currentUser?.profile_picture_url, selectedProfilePicture]);

  useEffect(() => () => {
    if (profilePicturePreview) URL.revokeObjectURL(profilePicturePreview);
  }, [profilePicturePreview]);

  useEffect(() => {
  autoResizeTextarea(technicalSkillsRef.current);
  autoResizeTextarea(completedCoursesRef.current);
}, [profileForm.technical_skills, profileForm.completed_courses]);

  function updateProfileField(field, value) {
    setProfileForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function fillProfileFromBackend(profile) {
  setProfileMissingFields(profile.submission_missing_fields || []);
  setProfileForm({
    full_name: profile.full_name || '',
    matric_number: profile.matric_number || '',
    programme: profile.programme || '',
    cgpa: profile.cgpa ?? '',
    email: profile.email || '',
    tools_proficiency: profile.tools_proficiency || '',
    technical_skills: formatCommaTextToLines(profile.technical_skills || ''),
    completed_courses: formatCommaTextToLines(profile.completed_courses || ''),
    project_experience: profile.project_experience || '',
  });

  setAiSummary(profile.ai_summary || '');
}

  function formatFileSize(sizeBytes) {
  if (!sizeBytes) return '';

  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }

  return `${(sizeBytes / 1024 / 1024).toFixed(2)} MB`;
}

  async function loadProfile() {
    setError('');

    try {
      const profile = await studentProfileApi.getMyProfile();
      fillProfileFromBackend(profile);
    } catch (err) {
      setError(err.message || 'Failed to load student profile.');
    }
  }

  async function loadDocuments() {
    setError('');

    try {
      const result = await studentProfileApi.getMyDocuments();
      setDocuments(result);
    } catch (err) {
      setError(err.message || 'Failed to load uploaded documents.');
    }
  }

  async function handleSaveProfile() {
  setError('');
  setMessage('');
  setIsSaving(true);

  try {
    const updatedProfile = await studentProfileApi.updateMyProfile({
      full_name: profileForm.full_name,
      matric_number: profileForm.matric_number,
      programme: profileForm.programme,
      cgpa: profileForm.cgpa === '' ? null : Number(profileForm.cgpa),
      email: profileForm.email,
      tools_proficiency: profileForm.tools_proficiency,
      technical_skills: formatLinesToCommaText(profileForm.technical_skills),
      completed_courses: formatLinesToCommaText(profileForm.completed_courses),
      project_experience: profileForm.project_experience,
    });

    fillProfileFromBackend(updatedProfile);

    // Clear old suitability because profile has changed
    sessionStorage.removeItem(SUITABILITY_CACHE_KEY);
    sessionStorage.removeItem(APPROVED_TITLES_CACHE_KEY);
    sessionStorage.removeItem(RANKINGS_CACHE_KEY);

    const storedUser = JSON.parse(sessionStorage.getItem('fypAuthUser') || 'null');

    if (storedUser) {
      const nameParts = (updatedProfile.full_name || '').trim().split(' ');

      const updatedUser = {
        ...storedUser,
        first_name: nameParts[0] || storedUser.first_name,
        last_name: nameParts.slice(1).join(' ') || '',
        full_name: updatedProfile.full_name || '',
        email: updatedProfile.email || storedUser.email,
      };

      authStorage.updateUser(updatedUser);
    }

    setMessage('Profile saved successfully.');
  } catch (err) {
    setError(err.message || 'Failed to save profile.');
  } finally {
    setIsSaving(false);
  }
}

  function handleProfilePictureSelection(event) {
    const file = event.target.files?.[0] || null;
    setError('');
    setMessage('');

    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Please choose a PNG, JPG, JPEG, or WEBP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Profile picture size cannot exceed 5 MB.');
      event.target.value = '';
      return;
    }

    if (profilePicturePreview) URL.revokeObjectURL(profilePicturePreview);
    setSelectedProfilePicture(file);
    setProfilePicturePreview(URL.createObjectURL(file));
  }

  async function handleUploadProfilePicture() {
    if (!selectedProfilePicture) return;

    setError('');
    setMessage('');
    setIsUploadingProfilePicture(true);
    try {
      const updatedUser = await studentProfileApi.uploadProfilePicture(selectedProfilePicture);
      authStorage.updateUser(updatedUser);
      setProfilePictureUrl(updatedUser.profile_picture_url || '');
      setSelectedProfilePicture(null);
      setProfilePicturePreview('');
      setIsProfilePictureViewerOpen(false);
      if (profilePictureInputRef.current) profilePictureInputRef.current.value = '';
      setMessage('Profile picture updated everywhere successfully.');
    } catch (uploadError) {
      setError(uploadError.message || 'Failed to upload profile picture.');
    } finally {
      setIsUploadingProfilePicture(false);
    }
  }

  async function handleRemoveProfilePicture() {
    if (!window.confirm('Remove your current profile picture?')) return;

    setError('');
    setMessage('');
    setIsRemovingProfilePicture(true);
    try {
      const updatedUser = await studentProfileApi.deleteProfilePicture();
      authStorage.updateUser(updatedUser);
      setProfilePictureUrl('');
      setSelectedProfilePicture(null);
      setProfilePicturePreview('');
      setIsProfilePictureViewerOpen(false);
      if (profilePictureInputRef.current) profilePictureInputRef.current.value = '';
      setMessage('Profile picture removed. Your initials are now shown as the fallback.');
    } catch (removeError) {
      setError(removeError.message || 'Failed to remove profile picture.');
    } finally {
      setIsRemovingProfilePicture(false);
    }
  }

  async function handleUploadDocument() {
    setError('');
    setMessage('');

    if (!selectedFile) {
      setError('Please choose a document first.');
      return;
    }

    setIsUploading(true);

    try {
      const result = await studentProfileApi.uploadDocument('cv', selectedFile);

      fillProfileFromBackend(result.profile);
      sessionStorage.removeItem(SUITABILITY_CACHE_KEY);

      const updatedDocuments = await studentProfileApi.getMyDocuments();
      setDocuments(updatedDocuments);

      setSelectedFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      setMessage('Document uploaded successfully. AI extracted profile information.');
    } catch (err) {
      setError(err.message || 'Failed to upload document.');
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDeleteDocument(documentId) {
  const confirmed = window.confirm('Are you sure you want to delete this document?');

  if (!confirmed) {
    return;
  }

  setError('');
  setMessage('');
  setDeletingDocumentId(documentId);

  try {
    const result = await studentProfileApi.deleteMyDocument(documentId);

    if (result.profile) {
      fillProfileFromBackend(result.profile);
    }
    sessionStorage.removeItem(SUITABILITY_CACHE_KEY);


    const updatedDocuments = await studentProfileApi.getMyDocuments();
    setDocuments(updatedDocuments);

    setMessage('Document deleted successfully. Profile has been updated based on remaining documents.');
  } catch (err) {
    setError(err.message || 'Failed to delete document.');
  } finally {
    setDeletingDocumentId(null);
  }
}

  async function handleViewDocument(documentId) {
    setError('');
    setMessage('');

    try {
      const blob = await studentProfileApi.viewDocument(documentId);
      const fileUrl = URL.createObjectURL(blob);

      window.open(fileUrl, '_blank', 'noopener,noreferrer');

      setTimeout(() => {
        URL.revokeObjectURL(fileUrl);
      }, 60000);
    } catch (err) {
      setError(err.message || 'Failed to open document.');
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="My Profile"
        action={
          <button
            type="button"
            className="primary-btn"
            onClick={handleSaveProfile}
            disabled={isSaving || isUploading}
          >
            {isSaving ? 'Saving...' : 'Save Profile'}
          </button>
        }
      />

      {error && <div className="form-alert error">{error}</div>}
      {message && <div className="form-alert success">{message}</div>}
      {profileMissingFields.length > 0 && (
        <div className="form-alert error">
          Complete these fields and save your profile before submitting an application: {profileMissingFields.join(', ')}.
        </div>
      )}

      <div className="two-column wide-left student-profile-form-layout">
        <Card>
          <div className="form-grid">
            <Field label="Full name">
              <input
                value={profileForm.full_name}
                onChange={(event) => updateProfileField('full_name', event.target.value)}
              />
            </Field>

            <Field label="Matric number">
              <input
                value={profileForm.matric_number}
                onChange={(event) => updateProfileField('matric_number', event.target.value)}
              />
            </Field>

            <Field label="Programme">
              <select
                value={profileForm.programme}
                onChange={(event) => updateProfileField('programme', event.target.value)}
              >
                <option value="">Select programme</option>

              

                {programmeOptions.map((programme) => (
                  <option key={programme} value={programme}>
                    {programme}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="CGPA">
              <input
                type="number"
                min="0"
                max="4"
                step="0.01"
                value={profileForm.cgpa}
                onChange={(event) => updateProfileField('cgpa', event.target.value)}
              />
            </Field>

            <Field label="Email">
              <input
                type="email"
                value={profileForm.email}
                onChange={(event) => updateProfileField('email', event.target.value)}
              />
            </Field>

            <Field label="Tools Proficiency">
              <input
                value={profileForm.tools_proficiency}
                onChange={(event) => updateProfileField('tools_proficiency', event.target.value)}
              />
            </Field>
          </div>

          <div className="profile-two-textarea-row">
  <Field label="Technical skills">
    <textarea
      ref={technicalSkillsRef}
      className="organized-textarea auto-height-textarea"
      value={profileForm.technical_skills}
      onChange={(event) => {
        updateProfileField('technical_skills', event.target.value);
        autoResizeTextarea(event.target);
      }}
    />
  </Field>

  <Field label="Completed courses">
    <textarea
      ref={completedCoursesRef}
      className="organized-textarea auto-height-textarea"
      value={profileForm.completed_courses}
      onChange={(event) => {
        updateProfileField('completed_courses', event.target.value);
        autoResizeTextarea(event.target);
      }}
    />
  </Field>
</div>

<div className="field project-experience-field">
  <span>Previous projects, internship tasks, or research experience</span>
  <textarea
    className="organized-textarea"
    rows={5}
    value={profileForm.project_experience === NO_PROJECT_EXPERIENCE ? '' : profileForm.project_experience}
    onChange={(event) => updateProfileField('project_experience', event.target.value)}
    disabled={profileForm.project_experience === NO_PROJECT_EXPERIENCE}
    placeholder="Describe what you did, the tools you used, and the outcome."
  />
  <label className="profile-no-experience-choice">
    <input
      type="checkbox"
      checked={profileForm.project_experience === NO_PROJECT_EXPERIENCE}
      onChange={(event) => updateProfileField('project_experience', event.target.checked ? NO_PROJECT_EXPERIENCE : '')}
    />
    I have no previous project, internship, or research experience
  </label>
</div>

<Field label="Upload Documents">
  <div className="upload-documents-layout">
    <div className="upload-documents-column">
      <div className="native-upload-row">
        <input
  ref={fileInputRef}
  type="file"
  accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
  onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
/>
      </div>

      <div className="uploaded-file-list-clean">
        {documents.length === 0 ? (
          <p className="no-uploaded-file-text">No documents uploaded yet.</p>
        ) : (
          documents.map((doc) => (
            <div key={doc.id} className="uploaded-file-pill-clean">
              <button
                type="button"
                className="uploaded-file-name-clean"
                onClick={() => handleViewDocument(doc.id)}
                title="Click to view document"
              >
                {doc.original_filename}
              </button>

              <span className="uploaded-file-size-clean">
                {formatFileSize(doc.size_bytes)}
              </span>

              <button
                type="button"
                className="uploaded-file-delete-clean"
                onClick={() => handleDeleteDocument(doc.id)}
                disabled={deletingDocumentId === doc.id}
                title="Delete document"
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
    </div>

    <button
      type="button"
      className="primary-btn upload-side-btn"
      onClick={handleUploadDocument}
      disabled={isSaving || isUploading || !selectedFile}
    >
      {isUploading ? 'Uploading...' : 'Upload'}
    </button>
  </div>
</Field>
        </Card>

        <aside className="student-profile-sidebar">
          <div className="profile-picture-standalone">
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

          <Card>
            <SectionTitle title="AI extracted summary"  />

            <div className="ai-summary-box">
              <Badge tone="purple">AI Agent Draft</Badge>
              <p>
                {aiSummary || 'No AI summary yet. Upload your CV or transcript to generate a summary.'}
              </p>
            </div>
          </Card>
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

export function ProposalPage({ setCurrentPage, confirmPathway, currentUser, routeParams = {}, proposalView = 'list' }) {
  const { getPolicy, refresh: refreshPolicies } = useActivityPolicies();
  const proposalPolicy = getPolicy('student_own_title_submission');
  const navigate = useNavigate();
  const mode = ['detail', 'form', 'approved-detail'].includes(proposalView) ? proposalView : 'list';
  const proposalListView = proposalView.startsWith('approved') ? 'approved' : 'lecturers';
  const proposalBasePath = '/student/application/proposal';
  const majorFields = ['Software Engineering', 'Computer System & Network', 'Artificial Intelligence', 'Information System', 'Multimedia'];
  const [selectedField, setSelectedField] = useState(majorFields[0]);
  const [proposalLecturerList, setProposalLecturerList] = useState([]);
  const [approvedProposals, setApprovedProposals] = useState([]);
  const [approvedTitlesLoading, setApprovedTitlesLoading] = useState(true);
  const [approvedTitlesError, setApprovedTitlesError] = useState('');
  const [approvedTitleQuery, setApprovedTitleQuery] = useState('');
  const [approvedSupervisor, setApprovedSupervisor] = useState('');
  const [approvedEntriesPerPage, setApprovedEntriesPerPage] = useState(25);
  const [approvedPage, setApprovedPage] = useState(1);
  const selectedApprovedProposal = approvedProposals.find((proposal) => String(proposal.id) === routeParams.proposalId);
  const selectedLecturer = proposalLecturerList.find((lecturer) => String(lecturer.id) === routeParams.lecturerId);
  const [proposalLoading, setProposalLoading] = useState(true);
  const [proposalSubmitting, setProposalSubmitting] = useState(false);
  const [proposalError, setProposalError] = useState('');
  const [profileMissingFields, setProfileMissingFields] = useState(null);
  const [proposalBlockedByRanking, setProposalBlockedByRanking] = useState(false);
  const [studentProposalField, setStudentProposalField] = useState('');
  const [formData, setFormData] = useState({
    title: '',
    area: majorFields[0],
    collaborator: '',
    tools: '',
    description: '',
    outcome: '',
  });

  function resolveProposalField(value) {
    const normalizedProgramme = normalizeDepartment(value);
    if (!normalizedProgramme) return '';

    return majorFields.find((field) => {
      const normalizedField = normalizeDepartment(field);
      return normalizedProgramme === normalizedField || normalizedProgramme.includes(normalizedField) || normalizedField.includes(normalizedProgramme);
    }) || '';
  }

  function isLecturerInStudentProgramme(lecturer) {
    return Boolean(studentProposalField) && normalizeDepartment(lecturer?.field) === normalizeDepartment(studentProposalField);
  }

  async function loadProposalData() {
    try {
      setProposalError('');
      setProposalLoading(true);
      setProposalBlockedByRanking(false);

      const savedRankings = await applicationApi.getMyRankings();
      if (Array.isArray(savedRankings) && savedRankings.length > 0) {
        setProposalBlockedByRanking(true);
        setProposalError('You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.');
        setProposalLecturerList([]);
        return;
      }

      const profile = await studentProfileApi.getMyProfile();
      setProfileMissingFields(profile.submission_missing_fields || []);
      const resolvedField = resolveProposalField(profile.programme);
      setStudentProposalField(resolvedField);

      setSelectedField(resolvedField || majorFields[0]);

      const lecturerData = await applicationApi.getProposalLecturers();
      const convertedLecturers = lecturerData.map(convertProposalLecturer);

      setProposalLecturerList(convertedLecturers);

      if (!resolvedField) {
        setProposalError('Update your programme in My Profile before submitting. You can still browse every lecturer.');
      }

    } catch (error) {
      setProfileMissingFields(null);
      setProposalError(error.message || 'Failed to load proposal lecturer list.');
      setProposalLecturerList([]);
    } finally {
      setProposalLoading(false);
    }
  }

  useEffect(() => {
    // Preserve edits when entering the form from the lecturer list. A direct form link
    // still loads the lecturer data once before showing the prefilled proposal.
    if (mode === 'form' && proposalLecturerList.length) return;
    loadProposalData();
  }, [currentUser?.id, proposalView, routeParams.lecturerId]);

  useEffect(() => {
    if (mode === 'form') return undefined;
    let active = true;
    let refreshing = false;
    function refreshDecisions() {
      if (document.visibilityState === 'hidden' || refreshing) return;
      refreshing = true;
      applicationApi.getProposalLecturers()
        .then((data) => { if (active) setProposalLecturerList(data.map(convertProposalLecturer)); })
        .catch(() => { /* Keep the current list until the next visit if a refresh fails. */ })
        .finally(() => { refreshing = false; });
    }
    window.addEventListener('focus', refreshDecisions);
    document.addEventListener('visibilitychange', refreshDecisions);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshDecisions);
      document.removeEventListener('visibilitychange', refreshDecisions);
    };
  }, [currentUser?.id, mode]);

  useEffect(() => {
    let active = true;
    setApprovedTitlesLoading(true);
    setApprovedTitlesError('');
    applicationApi.getApprovedOwnProposals()
      .then((data) => { if (active) setApprovedProposals(Array.isArray(data) ? data : []); })
      .catch((error) => { if (active) setApprovedTitlesError(error.message || 'Failed to load approved titles.'); })
      .finally(() => { if (active) setApprovedTitlesLoading(false); });
    return () => { active = false; };
  }, [currentUser?.id, proposalListView]);

  useEffect(() => {
    setApprovedPage(1);
  }, [selectedField, approvedTitleQuery, approvedSupervisor, approvedEntriesPerPage]);

  useEffect(() => {
    const detailField = mode === 'approved-detail' ? selectedApprovedProposal?.field : selectedLecturer?.field;
    if (detailField) setSelectedField(detailField);
  }, [mode, selectedApprovedProposal?.field, selectedLecturer?.field]);

  useEffect(() => {
    if (mode !== 'form' || !selectedLecturer) return;
    const existingSubmission = selectedLecturer.ownSubmission;
    setFormData({
      title: existingSubmission?.title || '',
      area: studentProposalField || selectedLecturer.field || majorFields[0],
      collaborator: existingSubmission?.collaborator === 'Not specified' ? '' : existingSubmission?.collaborator || '',
      tools: existingSubmission?.tools === 'Not specified' ? '' : existingSubmission?.tools || '',
      description: existingSubmission?.description || '',
      outcome: existingSubmission?.outcome || '',
    });
  }, [mode, selectedLecturer, studentProposalField]);

  const visibleMajorFields = majorFields;
  const filteredLecturers = proposalLecturerList.filter((lecturer) => lecturer.field === selectedField);
  const departmentApprovedTitles = approvedProposals.filter((proposal) => normalizeDepartment(proposal.field) === normalizeDepartment(selectedField));
  const approvedSupervisors = [...new Map(departmentApprovedTitles.map((proposal) => [String(proposal.lecturer_user_id), proposal.lecturer_name])).entries()];
  const filteredApprovedTitles = departmentApprovedTitles.filter((proposal) => {
    const text = `${proposal.title} ${proposal.lecturer_name} ${proposal.tools || ''}`.toLowerCase();
    return text.includes(approvedTitleQuery.toLowerCase().trim()) && (!approvedSupervisor || String(proposal.lecturer_user_id) === approvedSupervisor);
  });
  const approvedPageCount = Math.max(1, Math.ceil(filteredApprovedTitles.length / approvedEntriesPerPage));
  const activeApprovedPage = Math.min(approvedPage, approvedPageCount);
  const approvedStartIndex = (activeApprovedPage - 1) * approvedEntriesPerPage;
  const visibleApprovedTitles = filteredApprovedTitles.slice(approvedStartIndex, approvedStartIndex + approvedEntriesPerPage);
  const lecturerSubmissions = [...(selectedLecturer?.submissions || [])].sort((left, right) => {
    const approvedFirst = Number(right.status === 'Approved') - Number(left.status === 'Approved');
    if (approvedFirst) return approvedFirst;
    const leftDate = Date.parse(left.submittedAt) || 0;
    const rightDate = Date.parse(right.submittedAt) || 0;
    return rightDate - leftDate || Number(right.id) - Number(left.id);
  });
  const studentSubmissions = proposalLecturerList
    .map((lecturer) => lecturer.ownSubmission)
    .filter(Boolean);
  const activeLecturerIds = new Set(studentSubmissions.filter((submission) => submission.status !== 'Rejected').map((submission) => submission.lecturerId));
  const hasSubmittedToSelectedLecturer = Boolean(selectedLecturer?.ownSubmission);
  const canReviseSelectedProposal = ['Revision Requested', 'Rejected'].includes(selectedLecturer?.ownSubmission?.status);
  const submissionLimitReached = activeLecturerIds.size >= 5;
  const submissionUsesNewSlot = !hasSubmittedToSelectedLecturer || selectedLecturer?.ownSubmission?.status === 'Rejected';
  const submissionBlockedByLimit = submissionLimitReached && submissionUsesNewSlot;

  function openLecturerDetail(lecturer) {
    if (proposalBlockedByRanking) return;

    setProposalError('');
    navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(lecturer.id)}`);
  }

  function openProposalForm() {
    const existingSubmission = selectedLecturer?.ownSubmission;

    if (!proposalPolicy.can_submit) {
      setProposalError(proposalPolicy.reason);
      return;
    }

    if (proposalBlockedByRanking) {
      setProposalError('You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.');
      return;
    }

    if (!isLecturerInStudentProgramme(selectedLecturer)) {
      setProposalError('You can only submit own FYP titles to lecturers in your programme department.');
      return;
    }

    if (existingSubmission && !canReviseSelectedProposal) {
      setProposalError('You already submitted one own FYP title to this lecturer. Please choose a different lecturer.');
      return;
    }

    if (submissionBlockedByLimit) {
      setProposalError('You have reached the maximum of 5 active proposals. A rejected proposal frees a submission slot.');
      return;
    }

    setProposalError('');
    navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}/submit`);
  }

  async function submitToLecturer() {
    if (!selectedLecturer || !formData.title.trim()) return;
    if (!proposalPolicy.can_submit) return;
    if (proposalBlockedByRanking) return;
    if (!isLecturerInStudentProgramme(selectedLecturer)) return;
    if (hasSubmittedToSelectedLecturer && !canReviseSelectedProposal) return;
    if (submissionBlockedByLimit) return;

    try {
      setProposalSubmitting(true);
      setProposalError('');

      const currentPolicies = await refreshPolicies();
      const currentPolicy = livePolicyState(currentPolicies?.student_own_title_submission);
      if (!currentPolicy.can_submit) {
        setProposalError(currentPolicy.reason);
        return;
      }

      const currentProfile = await studentProfileApi.getMyProfile();
      const missingFields = currentProfile.submission_missing_fields || [];
      setProfileMissingFields(missingFields);
      if (missingFields.length) {
        setProposalError(`Complete My Profile before submitting: ${missingFields.join(', ')}.`);
        return;
      }

      await applicationApi.submitMyOwnProposal({
        lecturer_user_id: selectedLecturer.id,
        title: formData.title.trim(),
        area: formData.area,
        collaborator: formData.collaborator.trim() || null,
        tools: formData.tools.trim() || null,
        description: formData.description.trim() || null,
        outcome: formData.outcome.trim() || null,
      });

      confirmPathway?.('proposal');
      await loadProposalData();
      navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}`);
    } catch (error) {
      setProposalError(error.message || 'Failed to submit proposal.');
    } finally {
      setProposalSubmitting(false);
    }
  }

  function renderHero(title, trail, onBack = null) {
    return (
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <div className="hero-title-inline">
            <h1>{title}</h1>
          </div>
          <span><Breadcrumb>Application • {trail}</Breadcrumb></span>
          {onBack && (
            <div className="hero-back-row">
              <button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={onBack}>←</button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (mode !== 'list' && (mode === 'approved-detail' ? !selectedApprovedProposal : !selectedLecturer)) {
    const loading = mode === 'approved-detail' ? approvedTitlesLoading : proposalLoading;
    const error = mode === 'approved-detail' ? approvedTitlesError : proposalError;
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero(mode === 'approved-detail' ? 'Approved Title Details' : mode === 'form' ? 'Submit Proposed Title' : 'Lecturer Proposal Details', mode === 'approved-detail' ? 'Approved Titles' : 'Supervisor List', () => navigate(`${proposalBasePath}/${mode === 'approved-detail' ? 'approved-titles' : 'supervisors'}`))}
        <section className="proposal-flow-content">
          <Card><p>{loading ? 'Loading details...' : error || 'This record was not found.'}</p></Card>
        </section>
      </div>
    );
  }

  if (mode === 'approved-detail' && selectedApprovedProposal) {
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Approved Title Details', 'Approved Titles', () => navigate(`${proposalBasePath}/approved-titles`))}
        <section className="proposal-flow-content">
          <Card className="project-details-card approved-proposal-detail-card">
            <div className="approved-proposal-title"><h2>{selectedApprovedProposal.title}</h2><Badge tone="green">Approved</Badge></div>
            <div className="detail-grid clean-detail-grid">
              <div><span>Supervisor</span><strong>{selectedApprovedProposal.lecturer_name}</strong></div>
              <div><span>No of Student</span><strong>{selectedApprovedProposal.allocated_count ?? 0}/{selectedApprovedProposal.quota ?? 1}</strong></div>
              <div><span>Student Name</span><strong>{selectedApprovedProposal.student_name || 'Not available'}</strong></div>
              <div><span>Potential collaborator</span><strong>{selectedApprovedProposal.collaborator || 'Not specified'}</strong></div>
            </div>
            <SectionTitle title="Requirements" />
            <div className="requirement-grid approved-requirement-stack">
              <div><strong>Tools</strong><p>{selectedApprovedProposal.tools || 'Not specified'}</p></div>
              <div><strong>Description</strong><p>{selectedApprovedProposal.description || 'Not specified'}</p></div>
              <div><strong>Expected outcome</strong><p>{selectedApprovedProposal.outcome || 'Not specified'}</p></div>
            </div>
          </Card>
        </section>
      </div>
    );
  }

  if (mode === 'detail' && selectedLecturer) {
    const totalReceived = lecturerSubmissions.length;
    const totalApproved = lecturerSubmissions.filter((submission) => submission.status === 'Approved').length;
    const selectedLecturerAllowed = isLecturerInStudentProgramme(selectedLecturer);
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Lecturer Proposal Details', selectedLecturer.name, () => navigate(`${proposalBasePath}/supervisors`))}

        <section className="proposal-flow-content lecturer-detail-content">
          {proposalError && <div className="form-alert error">{proposalError}</div>}
          <ActivityDeadlineNotice policy={proposalPolicy} submissionStatus={selectedLecturer.ownSubmission?.status || 'Not submitted'} />
          <div className="lecturer-detail-layout">
            <div className="lecturer-detail-stack lecturer-detail-sidebar">
            <Card className="lecturer-info-card">
              <div className="lecturer-info-top">
                <div className="lecturer-avatar-large">{selectedLecturer.initials}</div>
                <div>
                  <h2>{selectedLecturer.name}</h2>
                  <span>{selectedLecturer.email}</span>
                </div>
              </div>

            </Card>

              <Card className="lecturer-scope-card">
                <div className="scope-grid">
                  <div>
                    <strong>Preferred scope</strong>
                    <p>{selectedLecturer.acceptedScope}</p>
                  </div>
                  <div>
                    <strong>Expected FYP level</strong>
                    <p>{selectedLecturer.expectedLevel}</p>
                  </div>
                </div>
              </Card>
            </div>

            <div className="lecturer-detail-stack lecturer-detail-main">
              <Card className="lecturer-submission-list-card">
                <div className="simple-section-heading">
                  <div>
                    <h2>Submitted proposed titles</h2>
                  </div>
                  <Badge tone="green">
                    {totalApproved}/{selectedLecturer.proposalQuota} approved title
                  </Badge>
                </div>

                <div className="proposal-submission-table-wrap">
                  <table className="proposal-submission-table">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Student</th>
                        <th>Proposed title</th>
                        <th>Submitted on</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lecturerSubmissions.map((submission, index) => {
                        const isOwnSubmission = selectedLecturer.ownSubmission?.id != null
                          && String(submission.id) === String(selectedLecturer.ownSubmission.id);
                        return (
                          <tr key={submission.id ?? `${submission.studentName}-${submission.title}-${index}`} className={isOwnSubmission ? 'proposal-own-submission-row' : undefined}>
                            <td>{index + 1}</td>
                            <td>{submission.studentName}</td>
                            <td>{submission.title}</td>
                            <td>{submission.submittedOn}</td>
                            <td><StatusPill status={submission.status === 'Submitted' ? 'Pending' : submission.status} /></td>
                          </tr>
                        );
                      })}
                      {lecturerSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="5" className="empty-table-message">No student proposal has been submitted to this lecturer yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
              <div className="lecturer-proposal-footer">
                <div className="lecturer-quota-grid">
                  <div>
                    <span>Received title:</span>
                    <strong className={totalReceived > selectedLecturer.proposalQuota ? 'received-title-over-quota' : 'received-title-within-quota'}>{totalReceived}</strong>
                  </div>
                  <div>
                    <span>Quota:</span>
                    <strong>{selectedLecturer.proposalQuota} student{selectedLecturer.proposalQuota > 1 ? 's' : ''}</strong>
                  </div>
                </div>
                <div className="lecturer-proposal-submit-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={openProposalForm}
                    disabled={!proposalPolicy.can_submit || !selectedLecturerAllowed || (hasSubmittedToSelectedLecturer && !canReviseSelectedProposal) || submissionBlockedByLimit}
                  >
                    {canReviseSelectedProposal ? '+ Resubmit' : hasSubmittedToSelectedLecturer ? 'Submitted' : '+ Submit'}
                  </button>
                  {!selectedLecturerAllowed && (
                    <small className="proposal-limit-text">Only can submit your own FYP titles to supervisors from your own department.</small>
                  )}
                  {hasSubmittedToSelectedLecturer && !canReviseSelectedProposal && (
                    <small className="proposal-limit-text">Only one active own FYP title can be submitted to the same lecturer.</small>
                  )}
                  {submissionBlockedByLimit && (
                    <small className="proposal-limit-text">You have reached the maximum of 5 active proposals.</small>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (mode === 'form' && selectedLecturer) {
    const canSubmit = proposalPolicy.can_submit && Boolean(formData.title.trim() && formData.description.trim() && formData.outcome.trim()) && profileMissingFields?.length === 0 && !proposalBlockedByRanking && isLecturerInStudentProgramme(selectedLecturer) && (!hasSubmittedToSelectedLecturer || canReviseSelectedProposal) && !submissionBlockedByLimit && !proposalLoading && !proposalSubmitting;
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Submit Proposed Title', selectedLecturer.name, () => navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}`))}

        <section className="proposal-flow-content lecturer-form-content">
          {proposalError && <div className="form-alert error">{proposalError}</div>}
          {profileMissingFields?.length > 0 && (
            <div className="form-alert error">
              Complete My Profile before submitting: {profileMissingFields.join(', ')}.{' '}
              <button type="button" className="ghost-btn small" onClick={() => setCurrentPage('profile')}>Open My Profile</button>
            </div>
          )}
          <div className="proposal-form-layout">
            <Card className="proposal-form-card refined-proposal-form-card">
            <div className="form-card-header">
              <Badge tone="blue">{activeLecturerIds.size}/5 active submissions</Badge>
            </div>

            <ActivityDeadlineNotice policy={proposalPolicy} submissionStatus={selectedLecturer.ownSubmission?.status || 'Not submitted'} />

            <div className="form-grid">
              <Field label="Project title">
                <input
                  value={formData.title}
                  onChange={(event) => setFormData((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Enter your proposed FYP title"
                />
              </Field>
              <Field label="Potential collaborator">
                <input
                  value={formData.collaborator}
                  onChange={(event) => setFormData((current) => ({ ...current, collaborator: event.target.value }))}
                  placeholder="Optional collaborator name"
                />
              </Field>
            </div>

            <Field label="Tools">
                <input
                  value={formData.tools}
                  onChange={(event) => setFormData((current) => ({ ...current, tools: event.target.value }))}
                  placeholder="Example: React.js, Python, MySQL"
                />
              </Field>

            <Field label="Project description">
              <textarea
                rows="6"
                value={formData.description}
                onChange={(event) => setFormData((current) => ({ ...current, description: event.target.value }))}
                placeholder="Describe the problem, proposed solution, target users, main features, and project scope."
              />
            </Field>

            <Field label="Expected outcome">
              <textarea
                rows="5"
                value={formData.outcome}
                onChange={(event) => setFormData((current) => ({ ...current, outcome: event.target.value }))}
                placeholder="Describe expected deliverables, prototype output, or evaluation result."
              />
            </Field>

            <div className="proposal-form-actions">
              <button type="button" className="ghost-btn" onClick={() => navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}`)}>Cancel</button>
              <button type="button" className="primary-btn" disabled={!canSubmit} onClick={submitToLecturer}>
                {proposalSubmitting ? 'Submitting...' : 'Submit proposal'}
              </button>
            </div>
          </Card>

          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="proposal-page-shell own-proposal-page">
      {renderHero('Propose Own FYP Title', 'Choose Lecturer', () => setCurrentPage('applicationPath'))}

      <section className="proposal-flow-content">
        {proposalError && <div className="form-alert error">{proposalError}</div>}
        <Card className="own-proposal-intro-card proposal-intro-card-clean">
          <div className="proposal-intro-text">
            <h2>Choose up to 5 preferred supervisors</h2>
            <p>
              You can submit your own FYP titles to supervisors from your own department only.
            </p>
          </div>
          <div className="proposal-intro-actions">
            <div className="proposal-count-badge">
              <strong>{activeLecturerIds.size}/5</strong>
              <span>active submissions</span>
            </div>
          </div>
        </Card>

        {proposalListView === 'lecturers' && <ActivityDeadlineNotice policy={proposalPolicy} submissionStatus={studentSubmissions.length ? 'Submitted' : 'Not submitted'} />}

        <Card className="proposal-category-card">
          {visibleMajorFields.map((field) => (
            <button
              type="button"
              key={field}
              className={selectedField === field ? 'project-category-item active' : 'project-category-item'}
              onClick={() => { setSelectedField(field); setApprovedSupervisor(''); }}
            >
              <span className="category-icon project-category-icon"><ProjectCategoryIcon category={field} /></span>
              <strong>{field}</strong>
            </button>
          ))}
        </Card>

        <Card className="lecturer-list-card">
          <div className="project-list-heading proposal-list-heading">
            <div>
              <h2>{proposalListView === 'lecturers' ? 'Supervisor List' : 'Approved Titles'}</h2>
            </div>
            <div className="proposal-list-tabs" role="group" aria-label="Proposal lists">
              <button type="button" className={proposalListView === 'lecturers' ? 'primary-btn small' : 'secondary-btn small'} aria-pressed={proposalListView === 'lecturers'} onClick={() => navigate(`${proposalBasePath}/supervisors`)}>Supervisor List</button>
              <button type="button" className={proposalListView === 'approved' ? 'primary-btn small' : 'secondary-btn small'} aria-pressed={proposalListView === 'approved'} onClick={() => navigate(`${proposalBasePath}/approved-titles`)}>Approved Titles</button>
            </div>
          </div>

          {proposalListView === 'lecturers' ? (
          <div className="proposal-lecturer-table-wrap">
            <table className="proposal-lecturer-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Lecturer</th>
                  <th>No of Student</th>
                  <th>Received Title</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {proposalLoading && (
                  <tr>
                    <td colSpan="5" className="empty-table-message">Loading lecturers...</td>
                  </tr>
                )}
                {!proposalLoading && filteredLecturers.map((lecturer, index) => {
                  const isOverQuota = lecturer.submissions.length > lecturer.proposalQuota;
                  return (
                    <tr key={lecturer.id} onClick={() => openLecturerDetail(lecturer)}>
                      <td>{index + 1}</td>
                      <td>
                        <div className="lecturer-table-name">
                          <span className="lecturer-avatar-small">{lecturer.initials}</span>
                          <div>
                            <strong>{lecturer.name}</strong>
                            <small>{lecturer.email}</small>
                          </div>
                        </div>
                      </td>
                      <td>{lecturer.proposalQuota} student{lecturer.proposalQuota > 1 ? 's' : ''}</td>
                      <td>
                        <Badge tone={isOverQuota ? 'red' : 'green'}>
                          {lecturer.submissions.length} title
                        </Badge>
                      </td>
                      <td>
                        <button type="button" className="table-icon-btn" onClick={(event) => { event.stopPropagation(); openLecturerDetail(lecturer); }}>
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!proposalLoading && filteredLecturers.length === 0 && (
                  <tr>
                    <td colSpan="5" className="empty-table-message">No lecturer is available for this department yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          ) : (
            <>
              <div className="project-table-toolbar approved-title-toolbar">
                <label className="approved-entries-control">Show <select aria-label="Approved titles per page" value={approvedEntriesPerPage} onChange={(event) => setApprovedEntriesPerPage(Number(event.target.value))}>{[10, 25, 50, 100].map((count) => <option key={count} value={count}>{count}</option>)}</select> entries</label>
                <div className="approved-title-filters">
                  <label>Search: <input value={approvedTitleQuery} onChange={(event) => setApprovedTitleQuery(event.target.value)} placeholder="title, supervisor, tools" /></label>
                  <label>Supervisor: <select value={approvedSupervisor} onChange={(event) => setApprovedSupervisor(event.target.value)}><option value="">All</option>{approvedSupervisors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
                </div>
              </div>
              {approvedTitlesError && <div className="form-alert error">{approvedTitlesError}</div>}
              <div className="proposal-lecturer-table-wrap approved-title-table-wrap">
                <table className="proposal-lecturer-table approved-title-table">
                  <thead><tr><th>No</th><th>Title</th><th>Supervisor</th><th>No of Students</th><th>Action</th></tr></thead>
                  <tbody>
                    {approvedTitlesLoading ? <tr><td colSpan="5" className="empty-table-message">Loading approved titles...</td></tr> : visibleApprovedTitles.map((proposal, index) => (
                      <tr key={proposal.id}>
                        <td>{approvedStartIndex + index + 1}</td><td>{proposal.title}</td><td>{proposal.lecturer_name}</td><td>{proposal.allocated_count ?? 0} of {proposal.quota ?? 1} student</td>
                        <td><button type="button" className="table-icon-btn" onClick={() => navigate(`${proposalBasePath}/approved-titles/${encodeURIComponent(proposal.id)}`)}>View</button></td>
                      </tr>
                    ))}
                    {!approvedTitlesLoading && !approvedTitlesError && filteredApprovedTitles.length === 0 && <tr><td colSpan="5" className="empty-table-message">No approved student-proposed titles found.</td></tr>}
                  </tbody>
                </table>
                {!approvedTitlesLoading && !approvedTitlesError && <div className="approved-title-pagination">
                  <span>Showing {filteredApprovedTitles.length ? approvedStartIndex + 1 : 0}–{Math.min(approvedStartIndex + approvedEntriesPerPage, filteredApprovedTitles.length)} of {filteredApprovedTitles.length} entries</span>
                  {approvedPageCount > 1 && <div><button type="button" className="secondary-btn small" disabled={activeApprovedPage === 1} onClick={() => setApprovedPage(activeApprovedPage - 1)}>Previous</button><span>Page {activeApprovedPage} of {approvedPageCount}</span><button type="button" className="secondary-btn small" disabled={activeApprovedPage === approvedPageCount} onClick={() => setApprovedPage(activeApprovedPage + 1)}>Next</button></div>}
                </div>}
              </div>
            </>
          )}
        </Card>
      </section>
    </div>
  );
}
export function ApplicationStatus({ selectedPathway, currentUser, setCurrentPage }) {
  const location = useLocation();
  const restoreApplicationDetails = Boolean(location.state?.showApplicationDetails);
  const item = applications[0];
  const [showDetails, setShowDetails] = useState(restoreApplicationDetails);
  const [statusLoading, setStatusLoading] = useState(true);
  const [hasCurrentApplication, setHasCurrentApplication] = useState(false);
  const [applicationId, setApplicationId] = useState('');
  const [applicationPathway, setApplicationPathway] = useState(
    () => selectedPathway || localStorage.getItem('selectedFypPathway') || 'ranking'
  );
  const [rankedChoices, setRankedChoices] = useState([]);
  const [rankingSubmittedOn, setRankingSubmittedOn] = useState('');
  const [ownProposalSubmissions, setOwnProposalSubmissions] = useState([]);

  function cleanApplicationIdPart(value) {
    return String(value || '').trim().replace(/[^a-z0-9]/gi, '').toUpperCase();
  }

  function buildStatusApplicationId(matricNumber, user, pathway) {
    const matricPart = cleanApplicationIdPart(matricNumber);
    const userPart = cleanApplicationIdPart(
      user?.matric_number ||
      user?.matricNo ||
      (user?.id ? `U${user.id}` : '') ||
      user?.email?.split('@')[0]
    );
    const studentPart = matricPart || userPart;
    const pathwaySuffix = pathway === 'proposal' ? '002' : '001';

    return studentPart ? `${studentPart}-2026-${pathwaySuffix}` : '';
  }

  function buildStatusRankedChoices(rankings, titles, suitabilityMap = {}) {
    const safeRankings = Array.isArray(rankings) ? rankings : [];
    const safeTitles = Array.isArray(titles) ? titles : [];
    const safeSuitabilityMap = suitabilityMap && typeof suitabilityMap === 'object' ? suitabilityMap : {};

    return safeRankings
      .map((ranking) => {
        const choice = Number(ranking.rank_position ?? ranking.rank);
        const titleId = ranking?.fyp_title_id ?? ranking?.projectId;
        const matchedTitle = safeTitles.find((title) => isSameTitleId(title.id, titleId));
        const suitabilityEntry = safeSuitabilityMap[titleId] || safeSuitabilityMap[String(titleId)] || safeSuitabilityMap[matchedTitle?.id] || safeSuitabilityMap[String(matchedTitle?.id)];

        if (!Number.isInteger(choice) || choice < 1 || choice > 5) {
          return null;
        }

        return {
          choice,
          title: matchedTitle?.title || ranking?.project_title || ranking?.title || `Project ${titleId || choice}`,
          supervisor:
            matchedTitle?.lecturer_name ||
            matchedTitle?.supervisor_name ||
            matchedTitle?.supervisor ||
            ranking?.supervisor_name ||
            ranking?.supervisor ||
            'Not available',
          suitability:
            suitabilityEntry?.suitability_score ??
            suitabilityEntry?.score ??
            matchedTitle?.suitability ??
            matchedTitle?.score ??
            ranking?.suitability ??
            ranking?.score ??
            null,
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.choice - right.choice);
  }

  function getSubmittedDate(value) {
    if (!value) return '';

    const parsedDate = new Date(value);
    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    return String(value).split(',')[0];
  }

  useEffect(() => {
    const preferredPathway = selectedPathway || localStorage.getItem('selectedFypPathway') || 'ranking';
    let isActive = true;

    setStatusLoading(true);
    setShowDetails(restoreApplicationDetails);
    setApplicationPathway(preferredPathway);
    setHasCurrentApplication(false);
    setApplicationId('');
    setRankedChoices([]);
    setRankingSubmittedOn('');
    setOwnProposalSubmissions([]);

    Promise.all([
      studentProfileApi.getMyProfile().catch((error) => {
        console.error('Failed to load student matric number for application ID:', error);
        return null;
      }),
      applicationApi.getMyOwnProposals(),
      applicationApi.getMyRankings(),
    ])
      .then(([profile, proposals, savedRankings]) => {
        if (!isActive) return;

        const safeProposals = Array.isArray(proposals) ? proposals : [];
        const safeSavedRankings = Array.isArray(savedRankings) ? savedRankings : [];
        const convertedProposals = safeProposals.map(convertOwnProposalSubmission);
        const detectedPathway = convertedProposals.length > 0
          ? 'proposal'
          : safeSavedRankings.length > 0
            ? 'ranking'
            : preferredPathway;
        const hasProposalApplication = convertedProposals.length > 0;
        const hasSavedRankings = safeSavedRankings.length > 0;
        const hasDetectedApplication = hasProposalApplication || hasSavedRankings;
        const cachedSuitability = readSessionCache(SUITABILITY_CACHE_KEY, {});

        setApplicationPathway(detectedPathway);
        setApplicationId(buildStatusApplicationId(profile?.matric_number, currentUser, detectedPathway));
        setOwnProposalSubmissions(convertedProposals);
        writeSessionCache(RANKINGS_CACHE_KEY, safeSavedRankings);
        setHasCurrentApplication(hasDetectedApplication);
        setRankingSubmittedOn(hasSavedRankings ? getSubmittedDate(safeSavedRankings[0]?.submitted_at || safeSavedRankings[0]?.submittedAt) : '');
        setRankedChoices(buildStatusRankedChoices(safeSavedRankings, [], cachedSuitability));
        setStatusLoading(false);

        if (detectedPathway !== 'ranking' || !hasSavedRankings) {
          return;
        }

        Promise.all([
          fypTitleApi.getApprovedTitlesForStudent(),
          suitabilityApi.getMyProjectSuitability(),
        ])
          .then(([approvedTitles, suitabilityResults]) => {
            if (!isActive) return;

            const safeApprovedTitles = Array.isArray(approvedTitles) ? approvedTitles : [];
            const suitabilityMap = buildSuitabilityMap(suitabilityResults);

            writeSessionCache(APPROVED_TITLES_CACHE_KEY, safeApprovedTitles);
            writeSessionCache(SUITABILITY_CACHE_KEY, suitabilityMap);
            setRankedChoices(buildStatusRankedChoices(safeSavedRankings, safeApprovedTitles, suitabilityMap));
          })
          .catch((error) => {
            console.error('Failed to load ranking detail scores:', error);
          });
      })
      .catch((error) => {
        console.error('Failed to load submitted application status:', error);
        if (isActive) {
          setHasCurrentApplication(false);
          setOwnProposalSubmissions([]);
          setRankedChoices([]);
          setRankingSubmittedOn('');
          setStatusLoading(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [selectedPathway, currentUser, restoreApplicationDetails]);

  const isProposalPathway = applicationPathway === 'proposal';
  const submittedOn = isProposalPathway
    ? getSubmittedDate(ownProposalSubmissions[0]?.submittedOn)
    : rankingSubmittedOn;
  const pathwayLabel = isProposalPathway
    ? 'Submit Own FYP Title'
    : 'Lecturer-Proposed Title';
  const latestProposal = ownProposalSubmissions[ownProposalSubmissions.length - 1];
  const latestResponseStatus = String(isProposalPathway ? latestProposal?.status : item.status).toLowerCase();
  const latestResponse = latestResponseStatus.includes('approved')
    ? 'Approved'
    : latestResponseStatus.includes('rejected')
      ? 'Rejected'
      : 'Pending';
  const getSimpleProposalStatus = (status) => {
    const value = String(status || '').toLowerCase();
    if (value.includes('approved')) return 'Approved';
    if (value.includes('rejected')) return 'Rejected';
    return 'Pending';
  };

  return (
    <div className="status-page-shell">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>My FYP Application</h1>
          <span><Breadcrumb>Status • Application Tracking</Breadcrumb></span>
        </div>
      </section>

      <section className="portal-hero-content">
        <Card className="application-status-table-card clean-application-card">
          <div className="application-status-topbar clean-application-topbar">
            <div>
              <h2>Current Application</h2>
            </div>
            {hasCurrentApplication ? <StatusPill status={item.status} /> : <Badge tone="amber">Not submitted</Badge>}
          </div>

          <div className="application-table-wrap clean-application-table-wrap">
            <table className="application-status-table clean-application-table">
              <thead>
                <tr>
                  <th>Application ID</th>
                  <th>Pathway</th>
                  <th>Submitted on</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {statusLoading && (
                  <tr>
                    <td colSpan="5" className="empty-table-message">Loading application status...</td>
                  </tr>
                )}

                {!statusLoading && !hasCurrentApplication && (
                  <tr>
                    <td colSpan="5" className="empty-table-message">No application submitted yet.</td>
                  </tr>
                )}

                {!statusLoading && hasCurrentApplication && (
                  <tr>
                    <td>{applicationId}</td>
                    <td>{pathwayLabel}</td>
                    <td>{submittedOn}</td>
                    <td>{latestResponse}</td>
                    <td>
                      <button type="button" className="primary-btn small" onClick={() => setShowDetails((current) => !current)}>
                        {showDetails ? 'Hide Details' : 'View Details'}
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {showDetails && hasCurrentApplication && (
          <Card className="application-detail-card">
            <SectionTitle title={isProposalPathway ? 'Own Proposal Details' : 'Application Details'} />

            {isProposalPathway ? (
              <>
                <div className="application-detail-table-wrap">
                  <table className="application-detail-table own-proposal-detail-table">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Proposed Title</th>
                        <th>Supervisor</th>
                        <th>Submitted on</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ownProposalSubmissions.map((submission, index) => (
                        <tr key={`${submission.lecturerId}-${submission.title}`}>
                          <td>{index + 1}</td>
                          <td>
                            <button
                              type="button"
                              className="table-link-name proposal-title-normal-link"
                              onClick={() => setCurrentPage('ownProposalStatusDetail', { proposalId: submission.id })}
                            >
                              {submission.title}
                            </button>
                          </td>
                          <td>{submission.lecturerName}</td>
                          <td>{submission.submittedOn}</td>
                          <td><StatusPill status={getSimpleProposalStatus(submission.status)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="application-detail-table-wrap">
                <table className="application-detail-table ranked-choice-detail-table">
                  <thead>
                    <tr>
                      <th>Choice</th>
                      <th>Project Title</th>
                      <th>Supervisor</th>
                      <th>Suitability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedChoices.map((choice) => (
                      <tr key={choice.choice}>
                        <td><span className="application-choice-pill">{choice.choice}</span></td>
                        <td>{choice.title}</td>
                        <td>{choice.supervisor}</td>
                        <td>{choice.suitability === null ? 'Not available' : `${choice.suitability}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </section>
    </div>
  );
}

export function OwnProposalStatusDetail({ routeParams, setCurrentPage }) {
  const [proposal, setProposal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const proposalId = routeParams?.proposalId;
  const listItems = (value) => String(value || 'Not specified')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  useEffect(() => {
    let isActive = true;
    setLoading(true);
    setError('');
    setProposal(null);

    applicationApi.getMyOwnProposals()
      .then((proposals) => {
        if (!isActive) return;
        const match = (Array.isArray(proposals) ? proposals : []).find(
          (item) => String(item.id) === String(proposalId)
        );

        if (!match) {
          setError('Proposal details were not found.');
          return;
        }

        setProposal(convertOwnProposalSubmission(match));
      })
      .catch((loadError) => {
        if (isActive) setError(loadError.message || 'Failed to load proposal details.');
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [proposalId]);

  return (
    <div className="status-page-shell own-proposal-status-detail-page">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Own Proposal Details</h1>
          <span><Breadcrumb>Status • Own Proposal Details</Breadcrumb></span>
          <div className="hero-back-row">
            <button
              type="button"
              className="secondary-btn back-inline-btn back-only-btn"
              onClick={() => setCurrentPage('status', {}, { state: { showApplicationDetails: true } })}
            >
              ←
            </button>
          </div>
        </div>
      </section>

      <section className="portal-hero-content own-proposal-status-detail-content">
        {loading && <Card className="project-details-card own-proposal-student-input-card"><p className="empty-note">Loading proposal details...</p></Card>}
        {error && <div className="form-alert error">{error}</div>}
        {proposal && (
          <Card className="project-details-card own-proposal-student-input-card">
            <div className="project-detail-title-row">
              <h2>{proposal.title}</h2>
            </div>

            <div className="requirement-grid">
              <div>
                <strong>Potential collaborator</strong>
                <ul>{listItems(proposal.collaborator).map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
              <div>
                <strong>Tools</strong>
                <ul>{listItems(proposal.tools).map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            </div>

            <div className="project-description-grid">
              <div className="description-box description-bottom-box">
                <strong>Description</strong>
                <p>{proposal.description || 'Not specified'}</p>
              </div>
              <div className="description-box description-bottom-box">
                <strong>Expected outcome</strong>
                <p>{proposal.outcome || 'Not specified'}</p>
              </div>
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}

export function AcademicProjectOnePage({ currentUser }) {
  const { getPolicy, refresh: refreshPolicies } = useActivityPolicies();
  const [activeSession, setActiveSession] = useState('monitoring');
  const [activePanel, setActivePanel] = useState('Panel 1');
  const [project, setProject] = useState(null);
  const [submissions, setSubmissions] = useState({ monitoring: null, viva: null, final_report: null });
  const [results, setResults] = useState({
    monitoring: { panel_1: null, panel_2: null },
    viva: { panel_1: null, panel_2: null },
  });
  const [links, setLinks] = useState({ monitoring: '', viva: '', final_report: '' });
  const [isLoading, setIsLoading] = useState(true);
  const [savingType, setSavingType] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const sessions = {
    monitoring: {
      label: 'Monitoring Session',
      icon: '👥',
      inputLabel: 'Google Drive Link',
      placeholder: 'Paste Google Drive link',
      resultTitle: 'Monitoring Result',
    },
    viva: {
      label: 'Viva Session',
      icon: '🛡',
      inputLabel: 'Viva Slide Link',
      placeholder: 'Paste viva slide link',
      resultTitle: 'Viva Result',
    },
    final_report: {
      label: 'Final Report Submission',
      icon: '📄',
      inputLabel: 'Final Report Link',
      placeholder: 'Paste final report link',
      resultTitle: 'Final Report Result',
    },
  };

  const current = sessions[activeSession];
  const submissionPolicy = getPolicy(activeSession);
  const currentResult = activeSession === 'final_report'
    ? null
    : results[activeSession]?.[activePanel === 'Panel 1' ? 'panel_1' : 'panel_2'];

  function applySubmissionState(data) {
    const nextSubmissions = data?.submissions || {};
    setProject(data?.project || null);
    setSubmissions({
      monitoring: nextSubmissions.monitoring || null,
      viva: nextSubmissions.viva || null,
      final_report: nextSubmissions.final_report || null,
    });
    setResults({
      monitoring: data?.results?.monitoring || { panel_1: null, panel_2: null },
      viva: data?.results?.viva || { panel_1: null, panel_2: null },
    });
    setLinks({
      monitoring: nextSubmissions.monitoring?.link_url || '',
      viva: nextSubmissions.viva?.link_url || '',
      final_report: nextSubmissions.final_report?.link_url || '',
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function loadSubmissions() {
      try {
        setIsLoading(true);
        setError('');
        const data = await academicProjectApi.getStudentSubmissions();
        if (!cancelled) applySubmissionState(data);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load Academic Project submissions.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadSubmissions();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  async function saveSubmission() {
    if (!submissionPolicy.can_submit) { setError(submissionPolicy.reason); return; }
    const linkUrl = links[activeSession].trim();
    const isUpdatingSubmission = Boolean(submissions[activeSession]);
    if (!linkUrl) {
      setError('Please paste a submission link.');
      setMessage('');
      return;
    }
    try {
      setSavingType(activeSession);
      setError('');
      setMessage('');
      const data = await academicProjectApi.saveStudentSubmission(activeSession, linkUrl);
      applySubmissionState(data);
      setMessage(isUpdatingSubmission ? 'Link updated successfully.' : 'Link saved successfully.');
    } catch (saveError) {
      setError(saveError.message || 'Failed to save submission.');
      await refreshPolicies();
    } finally {
      setSavingType('');
    }
  }

  return (
    <div className="academic-project-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Submission</h1>
          <span><Breadcrumb>Submission • {current.label}</Breadcrumb></span>
        </div>
      </section>

      <section className="academic-project-content">
        <Card className="academic-side-menu">
          {Object.entries(sessions).map(([key, session]) => (
            <button
              key={key}
              className={activeSession === key ? 'academic-side-item active' : 'academic-side-item'}
              type="button"
              onClick={() => {
                setActiveSession(key);
                setActivePanel('Panel 1');
                setError('');
                setMessage('');
              }}
            >
              <span aria-hidden="true">{session.icon}</span>
              <strong>{session.label}</strong>
            </button>
          ))}
        </Card>

        <div className="academic-main-stack">
          <Card className="academic-form-card">
            <div className="card-title-row">
              <h2>{current.label}</h2>
              <button
                type="button"
                className="primary-btn small"
                onClick={saveSubmission}
                disabled={isLoading || savingType === activeSession || !project || !submissionPolicy.can_submit}
              >
                {savingType === activeSession
                  ? 'Saving...'
                  : submissions[activeSession]
                    ? 'Update'
                    : 'Save'}
              </button>
            </div>

            <ActivityDeadlineNotice policy={submissionPolicy} submissionStatus={submissions[activeSession] ? 'Submitted' : 'Not submitted'} />
            <div className="drive-input-row">
              <label htmlFor={`academic-submission-${activeSession}`}>{current.inputLabel}</label>
              <div className="drive-input-box">
                <span className="drive-google-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" focusable="false">
                    <path d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.55h3.24c1.9-1.75 2.98-4.33 2.98-7.42Z" />
                    <path d="M12 22c2.7 0 4.98-.9 6.64-2.35l-3.24-2.55c-.9.6-2.05.96-3.4.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.63A10 10 0 0 0 12 22Z" />
                    <path d="M6.39 13.93A6.02 6.02 0 0 1 6.08 12c0-.67.12-1.32.31-1.93V7.44H3.04A10 10 0 0 0 2 12c0 1.61.39 3.14 1.04 4.56l3.35-2.63Z" />
                    <path d="M12 5.94c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.44l3.35 2.63C7.18 7.7 9.39 5.94 12 5.94Z" />
                  </svg>
                </span>
                <input
                  id={`academic-submission-${activeSession}`}
                  type="url"
                  value={links[activeSession]}
                  placeholder={isLoading ? 'Loading submission...' : current.placeholder}
                  disabled={isLoading || !project || !submissionPolicy.can_submit}
                  onChange={(event) => {
                    setLinks((previous) => ({ ...previous, [activeSession]: event.target.value }));
                    setError('');
                    setMessage('');
                  }}
                />
                <a
                  className={`drive-open-btn${links[activeSession].trim() ? '' : ' disabled'}`}
                  href={links[activeSession].trim() || undefined}
                  target="_blank"
                  rel="noreferrer"
                  aria-disabled={!links[activeSession].trim()}
                  onClick={(event) => {
                    if (!links[activeSession].trim()) event.preventDefault();
                  }}
                >
                  Open
                </a>
              </div>
              {submissions[activeSession]?.updated_at && (
                <small className="academic-submission-meta">
                  Last updated {formatMalaysiaTime(submissions[activeSession].updated_at)}
                </small>
              )}
              {error && <div className="form-alert error">{error}</div>}
            </div>
          </Card>

          {activeSession !== 'final_report' && (
            <Card className="academic-result-card">
              <div className="card-title-row">
                <h2>{current.resultTitle}</h2>
                <div className="panel-tabs">
                  {['Panel 1', 'Panel 2'].map((panel) => (
                    <button
                      key={panel}
                      className={activePanel === panel ? 'active' : ''}
                      type="button"
                      onClick={() => setActivePanel(panel)}
                    >
                      {panel}
                    </button>
                  ))}
                </div>
              </div>
              {currentResult ? (
                <div className="student-result-body">
                  <div className="student-result-summary">
                    <span>Evaluated by: <strong>{currentResult.evaluator_name}</strong></span>
                    <span>Overall Result: <strong>{currentResult.overall_result}</strong></span>
                  </div>
                  <div className="student-result-table-wrap">
                    <table className="student-result-table">
                      <thead>
                        <tr><th>No</th><th>Criteria/Dimension</th><th>Evaluation</th></tr>
                      </thead>
                      <tbody>
                        {(currentResult.criteria || []).flatMap((criterion, index, criteria) => [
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
                            <td><span className="student-evaluation-value">{criterion.rating}</span></td>
                          </tr>,
                        ])}
                        <tr className="evaluation-category-row">
                          <td colSpan="3">Overall</td>
                        </tr>
                        <tr className="evaluation-overall-row">
                          <td />
                          <td><strong>Overall Result</strong></td>
                          <td><span className="student-evaluation-value">{currentResult.overall_result}</span></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="student-result-feedback">
                    <div className="student-result-feedback-title">Comment/Suggestion</div>
                    <p>{currentResult.feedback || 'No comment provided.'}</p>
                  </div>
                </div>
              ) : (
                <p>No result has been published for {activePanel}.</p>
              )}
            </Card>
          )}
        </div>
      </section>

      {message && (
        <div className="ranking-choice-modal-backdrop" role="presentation" onMouseDown={() => setMessage('')}>
          <div
            className="ranking-choice-modal ranking-feedback-modal academic-submission-success-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="academic-submission-success-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button type="button" className="ranking-choice-close" aria-label="Close" onClick={() => setMessage('')}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <svg className="ranking-success-icon" viewBox="0 0 160 100" fill="none" aria-hidden="true">
              <circle cx="80" cy="50" r="38" fill="#e4f8e9" />
              <path d="m66 50 10 10 22-22" stroke="#25bf5b" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m22 33 8 6M17 54h9m-3 22 8-6m99-31 8-6m-4 21h9m-13 16 8 6" stroke="#25bf5b" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <h2 id="academic-submission-success-title">{message}</h2>
            <div className="ranking-feedback-actions">
              <button type="button" className="primary-btn" onClick={() => setMessage('')}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export function TemplatePage() {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewingId, setViewingId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadTemplates() {
      try {
        setLoading(true);
        setError('');
        const data = await templateFileApi.list();
        setTemplates(Array.isArray(data) ? data : []);
      } catch (loadError) {
        setError(loadError.message || 'Failed to load template files.');
      } finally {
        setLoading(false);
      }
    }

    loadTemplates();
  }, []);

  function formatUploadedDateTime(value) {
    if (!value) return { date: '-', time: '-' };
    const timestamp = String(value);
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp);
    const date = new Date(hasTimezone ? timestamp : `${timestamp}Z`);
    if (Number.isNaN(date.getTime())) return { date: '-', time: '-' };

    return {
      date: date.toLocaleDateString('en-MY', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kuala_Lumpur',
      }),
      time: date.toLocaleTimeString('en-MY', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kuala_Lumpur',
      }),
    };
  }

  async function viewTemplate(template) {
    try {
      setViewingId(template.id);
      setError('');
      const blob = await templateFileApi.view(template.id);
      const viewUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = viewUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(viewUrl), 60000);
    } catch (viewError) {
      setError(viewError.message || 'Failed to open template file.');
    } finally {
      setViewingId(null);
    }
  }

  async function downloadTemplate(template) {
    try {
      setDownloadingId(template.id);
      setError('');
      const blob = await templateFileApi.download(template.id);
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = template.original_filename || template.title;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
    } catch (downloadError) {
      setError(downloadError.message || 'Failed to download template file.');
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="template-page">
      <section className="project-browser-hero template-hero">
        <div className="project-browser-hero-inner">
          <h1>File Template</h1>
          <span><Breadcrumb>Template • Uploaded Files</Breadcrumb></span>
        </div>
      </section>

      <section className="template-content">
        <Card className="template-list-card">
          <div className="template-list-header">
            <h2>List of Uploaded Template</h2>
          </div>
          {error && <div className="form-alert error">{error}</div>}
          <div className="template-table-wrap">
            <table className="template-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Files</th>
                  <th>Uploaded On</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template, index) => {
                  const uploaded = formatUploadedDateTime(template.uploaded_at);
                  return (
                    <tr key={template.id}>
                      <td>{index + 1}</td>
                      <td>
                        <button
                          type="button"
                          className="template-link"
                          disabled={viewingId === template.id}
                          onClick={() => viewTemplate(template)}
                        >
                          {viewingId === template.id ? 'Opening...' : template.title}
                        </button>
                        <span className="table-subtext">{template.original_filename}</span>
                      </td>
                      <td><span>{uploaded.date}</span><span className="table-subtext">{uploaded.time}</span></td>
                      <td>
                        <button
                          type="button"
                          className="ghost-btn small"
                          disabled={downloadingId === template.id}
                          onClick={() => downloadTemplate(template)}
                        >
                          {downloadingId === template.id ? 'Downloading...' : 'Download'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!loading && templates.length === 0 && (
                  <tr>
                    <td colSpan="4" className="empty-table-message">No template file has been uploaded yet.</td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td colSpan="4" className="empty-table-message">Loading template files...</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </section>
    </div>
  );
}
