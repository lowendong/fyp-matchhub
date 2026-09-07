import { useEffect, useMemo, useRef, useState } from 'react';
import { studentProfileApi, fypTitleApi, suitabilityApi, applicationApi, templateFileApi, announcementApi, deadlineApi, panelApi, academicProjectApi } from '../services/api';
import { applications, projects } from '../data/mockData.js';
import { Badge, Card, Field, PageHeader, ProgressBar, ScoreRing, SectionTitle, StatCard, StatusPill, Table } from '../components/UI.jsx';

function getCurrentUserDisplayName(currentUser, fallback = 'Student') {
  const fullName = currentUser?.full_name || currentUser?.name;
  const splitName = `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim();

  return (fullName || splitName || fallback).trim();
}

export function StudentDashboard({ setCurrentPage, currentUser }) {
  const simpleMatches = projects.slice(0, 4);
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

  function formatAnnouncementDate(value) {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? '-'
      : date.toLocaleString('en-MY', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kuala_Lumpur',
        });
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
      <section className="student-dashboard-hero">
        <div className="dashboard-hero-inner">
          <div className="dashboard-hero-text">
            <h1>Welcome {welcomeName}!</h1>
            <p className="hero-breadcrumb">⌂ Dashboard • Latest Updated</p>
          </div>
        </div>
      </section>

      <section className="dashboard-overlap-grid dashboard-two-column-layout">
        <div className="dashboard-left-stack">
          <Card className="project-info-panel dashboard-floating-card">
            <div className="project-info-header">
              <h2>Project Information</h2>
              <span>▣</span>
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
              <span>Semester 2, 2025/2026</span>
            </div>
            <div className="dashboard-deadline-list">
              {deadlineEvents.map((deadline) => (
                <div key={deadline.id} className="dashboard-deadline-row">
                  <div>
                    <strong>{deadline.title}</strong>
                    <span>{formatDeadlineDate(deadline.deadline_date)}</span>
                  </div>
                  <StatusPill status={getDeadlineStatus(deadline.deadline_date)} />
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
                  <time>
                    <span>{formatAnnouncementDate(announcement.created_at)}</span>
                    <small>{announcement.audience}</small>
                  </time>
                  <article className="announcement-message">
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
const SUITABILITY_CACHE_KEY = 'studentSuitabilityCache';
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
  return `Topic added to Choice ${choice.choice}. Review and submit your ranking.`;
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
  () => ['All', ...Array.from(new Set(projectsWithSuitability.map((project) => project.supervisor)))],
  [projectsWithSuitability]
);

const filtered = useMemo(() => projectsWithSuitability.filter((project) => {
  const category = getProjectCategory(project);
  const searchText = `${project.title} ${project.supervisor} ${project.area} ${project.requiredSkills.join(' ')} ${project.tools.join(' ')}`.toLowerCase();
  const matchesQuery = searchText.includes(query.toLowerCase().trim());
  const matchesSupervisor = selectedSupervisor === 'All' || project.supervisor === selectedSupervisor;

  return category === selectedCategory && matchesQuery && matchesSupervisor;
}), [projectsWithSuitability, query, selectedCategory, selectedSupervisor]);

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

    return (
      <div className="project-browser-page student-project-detail-page">
        <section className="project-browser-hero compact-project-hero student-project-detail-hero">
          <div className="project-browser-hero-inner">
            <div className="hero-title-inline">
              <h1>Project Details</h1>
            </div>
            <span>⌂ Project • Project Details</span>
            <div className="hero-back-row">
              <button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={() => setDetailProject(null)}>←</button>
            </div>
          </div>
        </section>

        <section className="project-details-wrap">
          <Card className="project-details-card">
            <div className="details-topbar">
              <StatusPill status={detailProject.status} />
            </div>

            <div className="card-topline project-detail-titleline">
              <span>{detailProject.id}</span>
            </div>

            <div className="project-detail-title-row">
  <h2>{detailProject.title}</h2>
  <span className="project-match-badge">{detailProject.suitability}% match</span>
</div>

            <div className="detail-grid clean-detail-grid student-project-detail-grid">
              <div className="supervisor-detail-row"><span>Supervisor</span><strong>{detailProject.supervisor}</strong></div>
              <div><span>No of Student</span><strong>{detailProject.allocated}/{detailProject.quota} allocated</strong></div>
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

            {(detailProject.matchExplanation?.length > 0 || getSuitabilityComponentList(detailProject.componentScores).length > 0) && (
              <div className="student-detail-suitability-section">
                {detailProject.matchExplanation?.length > 0 && (
                  <div className="ai-summary-box project-match-explanation">
                    <Badge tone="purple">Suitability Engine</Badge>
                    <ul>
                      {detailProject.matchExplanation.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {getSuitabilityComponentList(detailProject.componentScores).length > 0 && (
                  <div className="student-suitability-components">
                    {getSuitabilityComponentList(detailProject.componentScores).map((component) => (
                      <div key={component.label}>
                        <span>{component.label}</span>
                        <strong>{component.score}%</strong>
                        {'total_count' in component && (
                          <small>
                            {component.total_count > 0
                              ? `${component.matched_count}/${component.total_count} requirement items`
                              : 'No requirement listed'}
                          </small>
                        )}
                        {'dynamic_weight' in component && component.label !== 'Final suitability' && (
                          <small>{component.dynamic_weight}% dynamic weight</small>
                        )}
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
                View only. You can rank FYP titles from your programme department only.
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
              <h2 id="ranking-choice-modal-title">Do you want to add this topic to which choice in your list?</h2>
              <p>{rankingDialogProject.title}</p>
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
      <section className="project-browser-hero">
        <div className="project-browser-hero-inner">
          <h1>Project</h1>
          <span>⌂ Project • Project List</span>
        </div>
      </section>

      <section className="project-browser-content">
        <Card className="project-category-card">
          {projectCategories.map((category) => (
            <button
              type="button"
              key={category}
              className={selectedCategory === category ? 'project-category-item active' : 'project-category-item'}
              onClick={() => setSelectedCategory(category)}
            >
              <span className="category-icon">{category === 'Software Engineering' ? '▥' : category === 'Artificial Intelligence' ? '▥' : category === 'Information System' ? '▣' : category === 'Multimedia' ? '▤' : '▦'}</span>
              <strong>{category}</strong>
            </button>
          ))}
        </Card>

        <Card className="project-title-list-card">
          <div className="project-list-heading with-filter">
            <div>
              <h2>Project Title List</h2>
            </div>

            <div className="project-list-filter-bar inline-filter-bar">
              <Field label="Search title or skill">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Example: React, AI, matching"
                />
              </Field>
              <Field label="Supervisor">
                <select value={selectedSupervisor} onChange={(event) => setSelectedSupervisor(event.target.value)}>
                  {supervisors.map((supervisor) => <option key={supervisor}>{supervisor}</option>)}
                </select>
              </Field>
            </div>
          </div>

          <div className="project-table-toolbar">
            <div className="entries-control">Show <select><option>100</option><option>50</option><option>25</option></select> entries</div>
            <div className="active-filter-label">{selectedCategory} • {filtered.length} project{filtered.length === 1 ? '' : 's'}</div>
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
                {filtered.map((project, index) => (
                  <tr key={project.id} onClick={() => setDetailProject(project)}>
                    <td>{index + 1}</td>
                    <td>{project.title}</td>
                    <td>{project.supervisor}</td>
                    <td>{project.allocated} of {project.quota} student{project.quota > 1 ? 's' : ''} {project.status === 'Full' && <Badge tone="purple">Full</Badge>}</td>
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
        </Card>
      </section>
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
          setPathwayMessage('You already submitted Lecturer-Posted Title ranking. Submit Own FYP Title is locked.');
        } else if (hasProposal) {
          setPathwayLock('proposal');
          setPathwayMessage('You already submitted Submit Own FYP Title. Lecturer-Posted Title ranking is locked.');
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
    <div className="application-flow-page">
      <section className="project-browser-hero">
        <div className="project-browser-hero-inner">
          <h1>FYP Application</h1>
          <span>⌂ Application • Choose Pathway</span>
        </div>
      </section>

      <section className="portal-hero-content">
        <div className="section-intro">
          <h2>Choose your application pathway</h2>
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
            <span>Select Lecturer-Posted Title</span>
            <strong>Rank 5 preferred FYP titles</strong>
            <small>{rankingBlocked && !pathwayLoading ? 'Locked because another pathway has been submitted.' : 'Choose from approved projects published by lecturers.'}</small>
          </button>

          <button
            type="button"
            className="pathway-choice-card"
            disabled={proposalBlocked}
            onClick={() => setCurrentPage('proposal')}
          >
            <span>Propose Own Title</span>
            <strong>Submit your own FYP title</strong>
            <small>{proposalBlocked && !pathwayLoading ? 'Locked because another pathway has been submitted.' : 'Choose up to five different lecturers and submit one title to each lecturer.'}</small>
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

function filterTitlesByProgramme(titles, programme) {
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

    return titleDepartment === studentProgramme;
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
      submittedOn: formatProposalDisplayDate(submission.submitted_at),
      status: submission.status || 'Submitted',
    })),
    ownSubmission: lecturer.own_submission
      ? convertOwnProposalSubmission(lecturer.own_submission)
      : null,
  };
}

export function RankingPage({ setCurrentPage, confirmPathway, currentUser }) {
  const [choices, setChoices] = useState(['', '', '', '', '']);
  const [rankingTitles, setRankingTitles] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [rankingPopupMessage, setRankingPopupMessage] = useState('');
  const [rankingError, setRankingError] = useState('');
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingBlockedByProposal, setRankingBlockedByProposal] = useState(false);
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
        const filteredCachedTitles = filterTitlesByProgramme(cachedTitles, studentProgramme);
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

      const filteredApprovedTitles = filterTitlesByProgramme(approvedTitles, studentProgramme);
      const convertedTitles = filteredApprovedTitles.map((title) =>
        convertRankingTitle(title, cachedSuitabilityMap)
      );

      setRankingTitles(convertedTitles);

      const serverRankings = await applicationApi.getMyRankings();
      const safeServerRankings = Array.isArray(serverRankings) ? serverRankings : [];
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
  const isComplete = choices.every(Boolean) && !hasDuplicate;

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

      if (!isComplete) {
        setRankingError('Please select exactly 5 different FYP titles.');
        return;
      }

      const rankedTitleIds = choices.map((title) => {
        const project = rankingTitles.find((item) => item.title === title);
        return project ? Number(project.id) : null;
      });

      if (rankedTitleIds.some((id) => !id)) {
        setRankingError('Some selected titles are invalid. Please select again.');
        return;
      }

      if (new Set(rankedTitleIds).size !== 5) {
        setRankingError('Duplicate FYP titles are not allowed.');
        return;
      }

      setRankingLoading(true);

      await applicationApi.submitMyRankings(rankedTitleIds);
      removeLocalCache(rankingDraftCacheKey);
      confirmPathway?.('ranking');

      setSubmitted(true);
      await loadRankingPageData();
      setRankingPopupMessage('Submitted successfully.');
    } catch (error) {
      setRankingError(error.message || 'Failed to submit ranking.');
    } finally {
      setRankingLoading(false);
    }
  }

  return (
    <div className="ranking-clean-page ranking-hero-page">
      <section className="project-browser-hero compact-project-hero ranking-page-hero">
        <div className="project-browser-hero-inner">
          <div className="hero-title-inline">
            <h1>Rank your preferred FYP titles</h1>
          </div>

          <span>⌂ Application • Ranking</span>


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

      <section className="portal-hero-content ranking-page-content">
        {rankingError && (
          <div className="form-alert error">
            {rankingError}
          </div>
        )}


        <Card className="preference-card">
          <div className="preference-heading">
            <div>
              <h2>Preference list</h2>
            </div>

            <Badge tone={isComplete ? 'green' : 'amber'}>
              {isComplete ? 'Ready to submit' : 'Incomplete'}
            </Badge>
          </div>

          {rankingBlockedByProposal ? (
            <p className="empty-note">Lecturer-posted title ranking is locked because you already submitted the Submit Own FYP Title pathway.</p>
          ) : (
            [0, 1, 2, 3, 4].map((index) => (
              <PreferenceSelect
                key={index}
                label={`Choice ${index + 1}`}
                value={choices[index]}
                options={rankingTitles}
                selectedTitles={selectedTitles}
                onChange={(title) => updateChoice(index, title)}
              />
            ))
          )}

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
              disabled={!isComplete || rankingLoading || rankingBlockedByProposal}
              onClick={handleSubmitFinalRanking}
            >
              {rankingLoading ? 'Submitting...' : 'Submit'}
            </button>
          </div>
        </Card>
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
            <button type="button" className="ranking-choice-close" aria-label="Close" onClick={() => setRankingPopupMessage('')}>X</button>
            <span className="ranking-choice-eyebrow">Success</span>
            <h2 id="ranking-feedback-modal-title">{rankingPopupMessage}</h2>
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
    const text = `${project.title} ${project.supervisor} ${project.area} ${project.requiredSkills.join(' ')} ${project.preferredSkills.join(' ')}`.toLowerCase();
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
      <label>{label}</label>

      <button
        type="button"
        className={isOpen ? 'preference-control open' : 'preference-control'}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
      >
        <span>{value || 'Select project title'}</span>
        <small>
          {selectedProject
            ? `${selectedProject.supervisor} • ${selectedProject.area} • ${selectedProject.suitability}% suitability`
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
              placeholder="Search project title, supervisor, area, or skill..."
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
                  <span>{project.title}</span>
                  <small>{project.supervisor} • {project.area} • {project.suitability}% suitability</small>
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

export function ProfileDocuments() {
  const fileInputRef = useRef(null);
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
  });

  const [aiSummary, setAiSummary] = useState('');
  const [documents, setDocuments] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    loadProfile();
    loadDocuments();
  }, []);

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
  setProfileForm({
    full_name: profile.full_name || '',
    matric_number: profile.matric_number || '',
    programme: profile.programme || '',
    cgpa: profile.cgpa ?? '',
    email: profile.email || '',
    tools_proficiency: profile.tools_proficiency || '',
    technical_skills: formatCommaTextToLines(profile.technical_skills || ''),
    completed_courses: formatCommaTextToLines(profile.completed_courses || ''),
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

      sessionStorage.setItem('fypAuthUser', JSON.stringify(updatedUser));

      window.dispatchEvent(new Event('fypUserUpdated'));
    }

    setMessage('Profile saved successfully.');
  } catch (err) {
    setError(err.message || 'Failed to save profile.');
  } finally {
    setIsSaving(false);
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

      <div className="two-column wide-left">
        <Card>
          <SectionTitle title="Student information" />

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

        <Card>
          <SectionTitle title="AI extracted summary" subtitle="Student can verify and edit before final submission." />

          <div className="ai-summary-box">
            <Badge tone="purple">AI Agent Draft</Badge>
            <p>
              {aiSummary || 'No AI summary yet. Upload your CV or transcript to generate a summary.'}
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ProposalPage({ setCurrentPage, confirmPathway, currentUser }) {
  const majorFields = ['Software Engineering', 'Computer System & Network', 'Artificial Intelligence', 'Information System', 'Multimedia'];
  const [selectedField, setSelectedField] = useState(majorFields[0]);
  const [proposalLecturerList, setProposalLecturerList] = useState([]);
  const [selectedLecturer, setSelectedLecturer] = useState(null);
  const [mode, setMode] = useState('list');
  const [proposalLoading, setProposalLoading] = useState(true);
  const [proposalSubmitting, setProposalSubmitting] = useState(false);
  const [proposalError, setProposalError] = useState('');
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

  async function loadProposalData(nextSelectedLecturerId = selectedLecturer?.id) {
    try {
      setProposalError('');
      setProposalLoading(true);
      setProposalBlockedByRanking(false);

      const savedRankings = await applicationApi.getMyRankings();
      if (Array.isArray(savedRankings) && savedRankings.length > 0) {
        setProposalBlockedByRanking(true);
        setProposalError('You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.');
        setProposalLecturerList([]);
        setSelectedLecturer(null);
        setMode('list');
        return;
      }

      const profile = await studentProfileApi.getMyProfile();
      const resolvedField = resolveProposalField(profile.programme);
      setStudentProposalField(resolvedField);

      setSelectedField(resolvedField || majorFields[0]);

      const lecturerData = await applicationApi.getProposalLecturers();
      const convertedLecturers = lecturerData.map(convertProposalLecturer);

      setProposalLecturerList(convertedLecturers);

      if (!resolvedField) {
        setProposalError('Update your programme in My Profile before submitting. You can still browse every lecturer.');
      }

      if (nextSelectedLecturerId) {
        const refreshedLecturer = convertedLecturers.find((lecturer) => lecturer.id === nextSelectedLecturerId);
        if (refreshedLecturer) {
          setSelectedLecturer(refreshedLecturer);
        }
      }
    } catch (error) {
      setProposalError(error.message || 'Failed to load proposal lecturer list.');
      setProposalLecturerList([]);
    } finally {
      setProposalLoading(false);
    }
  }

  useEffect(() => {
    loadProposalData(null);
  }, [currentUser?.id]);

  const visibleMajorFields = majorFields;
  const filteredLecturers = proposalLecturerList.filter((lecturer) => lecturer.field === selectedField);
  const lecturerSubmissions = selectedLecturer ? selectedLecturer.submissions : [];
  const studentSubmissions = proposalLecturerList
    .map((lecturer) => lecturer.ownSubmission)
    .filter(Boolean);
  const submittedLecturerIds = new Set(studentSubmissions.map((submission) => submission.lecturerId));
  const hasSubmittedToSelectedLecturer = selectedLecturer ? submittedLecturerIds.has(selectedLecturer.id) : false;
  const submissionLimitReached = submittedLecturerIds.size >= 5;

  function openLecturerDetail(lecturer) {
    if (proposalBlockedByRanking) return;

    setSelectedLecturer(lecturer);
    setProposalError('');
    setMode('detail');
  }

  function openProposalForm() {
    const existingSubmission = selectedLecturer?.ownSubmission;

    if (proposalBlockedByRanking) {
      setProposalError('You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.');
      return;
    }

    if (!isLecturerInStudentProgramme(selectedLecturer)) {
      setProposalError('You can only submit own FYP titles to lecturers in your programme department.');
      return;
    }

    if (existingSubmission) {
      setProposalError('You already submitted one own FYP title to this lecturer. Please choose a different lecturer.');
      return;
    }

    setFormData({
      title: '',
      area: studentProposalField || selectedLecturer?.field || majorFields[0],
      collaborator: '',
      tools: '',
      description: '',
      outcome: '',
    });
    setProposalError('');
    setMode('form');
  }

  async function submitToLecturer() {
    if (!selectedLecturer || !formData.title.trim()) return;
    if (proposalBlockedByRanking) return;
    if (!isLecturerInStudentProgramme(selectedLecturer)) return;
    if (hasSubmittedToSelectedLecturer) return;
    if (submissionLimitReached) return;

    try {
      setProposalSubmitting(true);
      setProposalError('');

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
      await loadProposalData(selectedLecturer.id);
      setMode('detail');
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
          <span>⌂ Application • {trail}</span>
          {onBack && (
            <div className="hero-back-row">
              <button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={onBack}>←</button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (mode === 'detail' && selectedLecturer) {
    const totalReceived = lecturerSubmissions.length;
    const selectedLecturerAllowed = isLecturerInStudentProgramme(selectedLecturer);
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Lecturer Proposal Details', selectedLecturer.name, () => setMode('list'))}

        <section className="proposal-flow-content lecturer-detail-content">
          {proposalError && <div className="form-alert error">{proposalError}</div>}
          <div className="lecturer-detail-layout">
            <Card className="lecturer-info-card">
              <div className="lecturer-info-top">
                <div className="lecturer-avatar-large">{selectedLecturer.initials}</div>
                <div>
                  <h2>{selectedLecturer.name}</h2>
                  <p>{selectedLecturer.department}</p>
                  <span>{selectedLecturer.email}</span>
                </div>
              </div>

              <div className="lecturer-quota-grid">
                <div>
                  <span>Quota</span>
                  <strong>{selectedLecturer.proposalQuota} student{selectedLecturer.proposalQuota > 1 ? 's' : ''}</strong>
                </div>
                <div>
                  <span>Received title</span>
                  <strong>{totalReceived}</strong>
                </div>
              </div>

              <button
                type="button"
                className="primary-btn full"
                onClick={openProposalForm}
                disabled={!selectedLecturerAllowed || hasSubmittedToSelectedLecturer || submissionLimitReached}
              >
                {hasSubmittedToSelectedLecturer ? 'Submitted to this lecturer' : '+ Submit your title here'}
              </button>
              {!selectedLecturerAllowed && (
                <small className="proposal-limit-text">Only lecturers from your programme department can receive your own FYP title.</small>
              )}
              {hasSubmittedToSelectedLecturer && (
                <small className="proposal-limit-text">Only one own FYP title can be submitted to the same lecturer.</small>
              )}
              {submissionLimitReached && !hasSubmittedToSelectedLecturer && (
                <small className="proposal-limit-text">You have reached the maximum of 5 different lecturers.</small>
              )}
            </Card>

            <div className="lecturer-detail-stack">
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

              <Card className="lecturer-submission-list-card">
                <div className="simple-section-heading">
                  <div>
                    <h2>Submitted proposed titles</h2>
                  </div>
                  <Badge tone={totalReceived > selectedLecturer.proposalQuota ? 'red' : totalReceived >= selectedLecturer.proposalQuota ? 'amber' : 'green'}>
                    {totalReceived}/{selectedLecturer.proposalQuota} quota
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
                      {lecturerSubmissions.map((submission, index) => (
                        <tr key={`${submission.studentName}-${submission.title}-${index}`}>
                          <td>{index + 1}</td>
                          <td>{submission.studentName}</td>
                          <td>{submission.title}</td>
                          <td>{submission.submittedOn}</td>
                          <td><StatusPill status={submission.status} /></td>
                        </tr>
                      ))}
                      {lecturerSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="5" className="empty-table-message">No student proposal has been submitted to this lecturer yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (mode === 'form' && selectedLecturer) {
    const canSubmit = Boolean(formData.title.trim()) && !proposalBlockedByRanking && isLecturerInStudentProgramme(selectedLecturer) && !hasSubmittedToSelectedLecturer && !submissionLimitReached && !proposalSubmitting;
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Submit Proposed Title', selectedLecturer.name, () => setMode('detail'))}

        <section className="proposal-flow-content lecturer-form-content">
          {proposalError && <div className="form-alert error">{proposalError}</div>}
          <div className="proposal-form-layout">
            <Card className="proposal-form-card refined-proposal-form-card">
            <div className="form-card-header">
              <div>
                <h2>Submit to {selectedLecturer.name}</h2>
              </div>
              <Badge tone="blue">{studentSubmissions.length + (hasSubmittedToSelectedLecturer ? 0 : 1)} / 5 lecturers</Badge>
            </div>

            <div className="form-grid">
              <Field label="Project title">
                <input
                  value={formData.title}
                  onChange={(event) => setFormData((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Enter your proposed FYP title"
                />
              </Field>
              <Field label="Project area">
                <select
                  value={formData.area}
                  onChange={(event) => setFormData((current) => ({ ...current, area: event.target.value }))}
                >
                  {(studentProposalField ? [studentProposalField] : majorFields).map((field) => <option key={field}>{field}</option>)}
                </select>
              </Field>
              <Field label="Potential collaborator">
                <input
                  value={formData.collaborator}
                  onChange={(event) => setFormData((current) => ({ ...current, collaborator: event.target.value }))}
                  placeholder="Optional collaborator name"
                />
              </Field>
              <Field label="Tools">
                <input
                  value={formData.tools}
                  onChange={(event) => setFormData((current) => ({ ...current, tools: event.target.value }))}
                  placeholder="Example: React.js, Python, MySQL"
                />
              </Field>
            </div>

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
              <button type="button" className="ghost-btn" onClick={() => setMode('detail')}>Cancel</button>
              <button type="button" className="primary-btn" disabled={!canSubmit} onClick={submitToLecturer}>
                {proposalSubmitting ? 'Submitting...' : 'Submit proposal'}
              </button>
            </div>
          </Card>

          <Card className="proposal-form-side-card">
            <div className="lecturer-info-top compact-form-summary">
              <div className="lecturer-avatar-large">{selectedLecturer.initials}</div>
              <div>
                <h2>{selectedLecturer.name}</h2>
                <p>{selectedLecturer.department}</p>
              </div>
            </div>
            <div className="lecturer-quota-grid single-column-quota">
              <div>
                <span>Quota</span>
                <strong>{selectedLecturer.proposalQuota} student{selectedLecturer.proposalQuota > 1 ? 's' : ''}</strong>
              </div>
              <div>
                <span>Received title</span>
                <strong>{lecturerSubmissions.length}</strong>
              </div>
            </div>
            <div className="proposal-form-guidance">
              <strong>Expected proposal level</strong>
              <p>{selectedLecturer.expectedLevel}</p>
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
            <h2>Choose up to 5 preferred lecturers</h2>
            <p>
              Browse lecturers from every department and view their requirements. You can submit your own FYP title only to lecturers from your programme department.
            </p>
          </div>
          <div className="proposal-intro-actions">
            <div className="proposal-count-badge">
              <strong>{submittedLecturerIds.size}/5</strong>
              <span>lecturers selected</span>
            </div>
          </div>
        </Card>

        <Card className="proposal-category-card">
          {visibleMajorFields.map((field) => (
            <button
              type="button"
              key={field}
              className={selectedField === field ? 'project-category-item active' : 'project-category-item'}
              onClick={() => setSelectedField(field)}
            >
              <span className="category-icon">{field === 'Software Engineering' ? '▥' : field === 'Artificial Intelligence' ? '▥' : field === 'Information System' ? '▣' : field === 'Multimedia' ? '▤' : '▦'}</span>
              <strong>{field}</strong>
            </button>
          ))}
        </Card>

        <Card className="lecturer-list-card">
          <div className="project-list-heading">
            <div>
              <h2>Lecturer List</h2>
              <p>{selectedField} • {filteredLecturers.length} lecturer{filteredLecturers.length === 1 ? '' : 's'}</p>
            </div>
          </div>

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
                  const alreadySubmitted = submittedLecturerIds.has(lecturer.id);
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
                        <Badge tone={isOverQuota ? 'red' : lecturer.submissions.length >= lecturer.proposalQuota ? 'amber' : 'green'}>
                          {lecturer.submissions.length} title
                        </Badge>
                      </td>
                      <td>
                        <button type="button" className="ghost-btn small" onClick={(event) => { event.stopPropagation(); openLecturerDetail(lecturer); }}>
                          {alreadySubmitted ? 'View' : 'View'}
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
        </Card>
      </section>
    </div>
  );
}
export function ApplicationStatus({ selectedPathway, currentUser }) {
  const item = applications[0];
  const [showDetails, setShowDetails] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [hasCurrentApplication, setHasCurrentApplication] = useState(false);
  const [applicationId, setApplicationId] = useState('');
  const [applicationPathway, setApplicationPathway] = useState(
    () => selectedPathway || localStorage.getItem('selectedFypPathway') || 'ranking'
  );
  const [rankedChoices, setRankedChoices] = useState([]);
  const [rankingSubmittedOn, setRankingSubmittedOn] = useState('');
  const [ownProposalSubmissions, setOwnProposalSubmissions] = useState([]);
  const [selectedOwnProposalId, setSelectedOwnProposalId] = useState(null);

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
    setShowDetails(false);
    setApplicationPathway(preferredPathway);
    setHasCurrentApplication(false);
    setApplicationId('');
    setRankedChoices([]);
    setRankingSubmittedOn('');
    setOwnProposalSubmissions([]);
    setSelectedOwnProposalId(null);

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
  }, [selectedPathway, currentUser]);

  const isProposalPathway = applicationPathway === 'proposal';
  const selectedOwnProposal = isProposalPathway
    ? ownProposalSubmissions.find((submission) => submission.id === selectedOwnProposalId) || null
    : null;
  const submittedOn = isProposalPathway
    ? getSubmittedDate(ownProposalSubmissions[0]?.submittedOn)
    : rankingSubmittedOn;
  const pathwayLabel = isProposalPathway
    ? `Submit Own FYP Title (${ownProposalSubmissions.length}/5 lecturers)`
    : 'Lecturer-Posted Title';
  const latestProposal = ownProposalSubmissions[ownProposalSubmissions.length - 1];
  const latestResponse = isProposalPathway
    ? latestProposal?.lecturerResponse || `Waiting for lecturer response (${ownProposalSubmissions.length} submitted)`
    : item.nextStep;

  return (
    <div className="status-page-shell">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>My FYP Application</h1>
          <span>⌂ Status • Application Tracking</span>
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
                  <th>Latest Response</th>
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
                  <table className="application-detail-table">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Lecturer</th>
                        <th>Proposed Title</th>
                        <th>Submitted on</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ownProposalSubmissions.map((submission, index) => (
                        <tr key={`${submission.lecturerId}-${submission.title}`}>
                          <td>{index + 1}</td>
                          <td>{submission.lecturerName}</td>
                          <td>
                            <button
                              type="button"
                              className="table-link-name proposal-title-normal-link"
                              onClick={() => setSelectedOwnProposalId(submission.id)}
                            >
                              {submission.title}
                            </button>
                          </td>
                          <td>{submission.submittedOn}</td>
                          <td><StatusPill status={submission.status || "Submitted"} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedOwnProposal && (
                  <div className="own-proposal-status-detail-panel">
                    <div className="own-proposal-status-detail-header">
                      <div>
                        <span>Submitted title details</span>
                        <h3>{selectedOwnProposal.title}</h3>
                      </div>
                      <StatusPill status={selectedOwnProposal.status || "Submitted"} />
                    </div>

                    <div className="own-proposal-status-detail-grid">
                      <div>
                        <span>Lecturer</span>
                        <strong>{selectedOwnProposal.lecturerName}</strong>
                      </div>
                      <div>
                        <span>Submitted on</span>
                        <strong>{selectedOwnProposal.submittedOn}</strong>
                      </div>
                      <div>
                        <span>Project area</span>
                        <strong>{selectedOwnProposal.area || 'Not specified'}</strong>
                      </div>
                      <div>
                        <span>Potential collaborator</span>
                        <strong>{selectedOwnProposal.collaborator || 'Not specified'}</strong>
                      </div>
                      <div className="full-span">
                        <span>Tools</span>
                        <strong>{selectedOwnProposal.tools || 'Not specified'}</strong>
                      </div>
                      <div className="full-span own-proposal-status-long-text">
                        <span>Project description</span>
                        <p>{selectedOwnProposal.description || 'No project description submitted.'}</p>
                      </div>
                      <div className="full-span own-proposal-status-long-text">
                        <span>Expected outcome</span>
                        <p>{selectedOwnProposal.outcome || 'No expected outcome submitted.'}</p>
                      </div>
                      <div className="full-span own-proposal-status-long-text">
                        <span>Latest lecturer response</span>
                        <p>{selectedOwnProposal.lecturerResponse || 'Waiting for lecturer response'}</p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="application-detail-table-wrap">
                <table className="application-detail-table">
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
export function AcademicProjectOnePage({ currentUser }) {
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
    const linkUrl = links[activeSession].trim();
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
      setMessage(`${current.label} saved successfully.`);
    } catch (saveError) {
      setError(saveError.message || 'Failed to save submission.');
    } finally {
      setSavingType('');
    }
  }

  return (
    <div className="academic-project-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Academic Project 1</h1>
          <span>⌂ Academic Project 1 • {current.label}</span>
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
              <span>{session.icon}</span>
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
                disabled={isLoading || savingType === activeSession || !project}
              >
                {savingType === activeSession
                  ? 'Saving...'
                  : submissions[activeSession]
                    ? 'Update Submission'
                    : 'Save Submission'}
              </button>
            </div>

            <div className="drive-input-row">
              <label htmlFor={`academic-submission-${activeSession}`}>{current.inputLabel}</label>
              <div className="drive-input-box">
                <span>↗</span>
                <input
                  id={`academic-submission-${activeSession}`}
                  type="url"
                  value={links[activeSession]}
                  placeholder={isLoading ? 'Loading submission...' : current.placeholder}
                  disabled={isLoading || !project}
                  onChange={(event) => {
                    setLinks((previous) => ({ ...previous, [activeSession]: event.target.value }));
                    setError('');
                    setMessage('');
                  }}
                />
              </div>
              {submissions[activeSession]?.updated_at && (
                <small className="academic-submission-meta">
                  Last updated {new Date(submissions[activeSession].updated_at).toLocaleString('en-MY')}
                </small>
              )}
              {error && <div className="form-alert error">{error}</div>}
              {message && <div className="form-alert success">{message}</div>}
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
                            <td>{criterion.rating}</td>
                          </tr>,
                        ])}
                        <tr className="evaluation-category-row">
                          <td colSpan="3">Overall</td>
                        </tr>
                        <tr className="evaluation-overall-row">
                          <td />
                          <td><strong>Overall Result</strong></td>
                          <td>{currentResult.overall_result}</td>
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
          <span>⌂ Template • Uploaded Files</span>
        </div>
      </section>

      <section className="template-content">
        <Card className="template-list-card">
          <div className="template-list-header">
            <h2>List of Uploaded Template</h2>
            <span>Semester 2, 2025/2026</span>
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
