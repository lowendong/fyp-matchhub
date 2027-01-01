import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { authStorage, studentProfileApi, fypTitleApi, suitabilityApi, applicationApi, templateFileApi, announcementApi, deadlineApi, panelApi, academicProjectApi } from '../services/api';
import ActivityDeadlineNotice, { ActivityDeadlineReason, InformationNotice } from '../components/ActivityDeadlineNotice.jsx';
import { ACADEMIC_SUBMISSION_OPTIONS, calendarDeadlineStatus, deadlineWindowStatus, formatMalaysiaTime, livePolicyState, useActivityPolicies } from '../services/deadlinePolicy.js';
import ApplicationRoundStatus from '../components/ApplicationRoundStatus.jsx';
import { getOwnProposals, useApplicationState } from '../services/applicationState.js';
import { showAlert, confirmAction } from '../services/appDialogs.js';
import { focusFirstInvalid, getApiFieldErrors, getFieldValidationMessage } from '../services/formValidation.js';
import { ProjectCategoryIcon } from '../components/DepartmentTabs.jsx';
import { Avatar, ProfilePictureViewer, Breadcrumb, Badge, Card, Field, PageHeader, ProgressBar, SectionTitle, StatusPill, Table } from '../components/UI.jsx';

const NO_PROJECT_EXPERIENCE = 'No prior project, internship, or research experience';
const DASHBOARD_MATCHES_CACHE_KEY = 'studentDashboardMatches';
const DASHBOARD_MATCHES_CACHE_MS = 5 * 60_000;

function getCurrentUserDisplayName(currentUser, fallback = 'Student') {
  const fullName = currentUser?.full_name || currentUser?.name;
  const splitName = `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim();

  return (fullName || splitName || fallback).trim();
}

function useStudentDashboardProjects(studentId) {
  const cacheKey = `${DASHBOARD_MATCHES_CACHE_KEY}:${studentId}`;
  const [profile, setProfile] = useState(null);
  const [approvedTitles, setApprovedTitles] = useState(null);
  const [matches, setMatches] = useState(() => readSessionCache(cacheKey, null)?.matches ?? null);
  const [matchesRefreshing, setMatchesRefreshing] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [matchesError, setMatchesError] = useState('');

  useEffect(() => {
    if (studentId == null) return;
    let active = true;
    let fetching = false;
    let snapshot = readSessionCache(cacheKey, null);

    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const [profileResult, titlesResult] = await Promise.allSettled([
          studentProfileApi.getMyProfile(), fypTitleApi.getApprovedTitlesForStudent(),
        ]);
        if (!active) return;

        const nextProfile = profileResult.value;
        const nextTitles = Array.isArray(titlesResult.value) ? titlesResult.value : null;
        setProfile(nextProfile ?? null);
        setProfileError(Number.isFinite(nextProfile?.submission_completion_percent) ? '' : 'Unable to load profile completion.');
        setApprovedTitles(nextTitles ?? null);
        if (!nextProfile || !nextTitles) {
          setMatchesError('Unable to load project matches.');
          return;
        }

        const eligibleTitles = filterAvailableTitlesByProgramme(nextTitles, nextProfile.programme);
        // Eligible titles change when places fill or free up, even if no title was edited.
        const revision = JSON.stringify([nextProfile.updated_at, eligibleTitles.map(title => [title.id, title.updated_at])]);
        setMatchesError('');
        const snapshotIsUsable = snapshot?.matches?.length || !eligibleTitles.length;
        if (snapshotIsUsable && snapshot?.revision === revision && Date.now() - snapshot.savedAt < DASHBOARD_MATCHES_CACHE_MS) return;

        setMatchesRefreshing(true);
        const results = eligibleTitles.length ? await suitabilityApi.getMyProjectSuitability({ summaryLimit: 2 }) : [];
        if (!active) return;
        const titlesById = new Map(eligibleTitles.map(title => [String(title.id), title]));
        const topMatches = results
          .filter(item => Number.isFinite(item.suitability_score) && titlesById.has(String(item.project_id)))
          .sort((left, right) => right.suitability_score - left.suitability_score || left.project_id - right.project_id)
          .slice(0, 2)
          .map(item => {
            const { id, title, lecturer_name } = titlesById.get(String(item.project_id));
            return { id, title, lecturer_name, score: item.suitability_score };
          });
        if (eligibleTitles.length && !topMatches.length) {
          // Open titles exist, so an empty answer is wrong. Try again on the next refresh instead of saving it.
          setMatchesError('Unable to load project matches.');
          return;
        }
        snapshot = { revision, matches: topMatches, savedAt: Date.now() };
        writeSessionCache(cacheKey, snapshot);
        setMatches(topMatches);
      } catch {
        if (active) setMatchesError('Unable to load project matches.');
      } finally {
        fetching = false;
        if (active) setMatchesRefreshing(false);
      }
    }

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') refresh();
    }

    refresh();
    const poll = setInterval(refreshWhenVisible, 15000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      clearInterval(poll);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [cacheKey, studentId]);

  const eligibleTitles = approvedTitles && profile && filterAvailableTitlesByProgramme(approvedTitles, profile.programme);
  const visibleMatches = (matches ?? []).filter(match => !eligibleTitles || eligibleTitles.some(title => isSameTitleId(title.id, match.id)));
  return { profile, profileError, approvedTitles, matches: visibleMatches, matchesError,
    matchesLoading: !visibleMatches.length && (matchesRefreshing || (matches === null && !matchesError)),
    matchesRefreshing: visibleMatches.length > 0 && (!approvedTitles || matchesRefreshing) && !matchesError,
  };
}

export function StudentDashboard({ setCurrentPage, currentUser }) {
  const welcomeName = getCurrentUserDisplayName(currentUser);
  const { state: application, error: rankingError, loading: rankingLoading } = useApplicationState();
  const { profile, profileError, approvedTitles, matches, matchesError, matchesLoading, matchesRefreshing } = useStudentDashboardProjects(currentUser?.id);
  const currentRound = application?.application_round;
  const [draft, setDraft] = useState(null);
  const [latestAnnouncements, setLatestAnnouncements] = useState([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementsError, setAnnouncementsError] = useState('');
  const [deadlineEvents, setDeadlineEvents] = useState([]);
  const [deadlinesLoading, setDeadlinesLoading] = useState(true);
  const [deadlinesError, setDeadlinesError] = useState('');
  const [deadlineNow, setDeadlineNow] = useState(Date.now);
  const openDeadlines = deadlineEvents.filter(deadline => calendarDeadlineStatus(deadline, deadlineNow) === 'Open');
  const [projectInformation, setProjectInformation] = useState(null);
  const [projectLoading, setProjectLoading] = useState(true);
  const [projectError, setProjectError] = useState('');

  useEffect(() => {
    if (!currentRound) return;
    let active = true;
    function refreshDraft() {
      applicationApi.getMyRankingDraft(currentRound).then(saved => {
        if (active) setDraft({ round: currentRound, choices: saved.choices || readBrowserRankingDraft(currentUser, currentRound) || [] });
      }).catch(() => { /* Keep the last known draft; rankings still load separately. */ });
    }
    refreshDraft();
    window.addEventListener('focus', refreshDraft);
    return () => { active = false; window.removeEventListener('focus', refreshDraft); };
  }, [currentRound, currentUser]);

  const draftChoices = draft?.round === currentRound && !application?.has_title && application?.selected_pathway !== 'pathway2'
    ? draft?.choices || [] : [];
  const validDraftChoices = draftChoices.length && approvedTitles && profile?.programme
    ? filterChoicesByAvailableTitles(draftChoices, filterAvailableTitlesByProgramme(approvedTitles, profile.programme)) : draftChoices;
  const draftCount = new Set(validDraftChoices.filter(Boolean).map(choice => choice.id ?? choice.title)).size;
  const submittedCount = application?.rounds?.find(round => round.application_round === currentRound)?.rankings?.length ?? 0;
  const rankingCount = submittedCount || draftCount;
  const profilePercent = profile?.submission_completion_percent;
  const profileMessage = profileError || (!profile ? 'Loading profile...' : profilePercent < 100 ? 'Required profile fields' : '');
  const rankingMessage = rankingError ? 'Unable to load rankings.'
    : rankingLoading ? 'Loading ranking...'
    : !submittedCount && draftCount ? 'Draft saved' : '';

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
    let cancelled = false;
    let fetching = false;
    async function loadAnnouncements() {
      if (fetching) return;
      fetching = true;
      try {
        const data = await announcementApi.listForStudent();
        if (cancelled) return;
        setLatestAnnouncements(Array.isArray(data) ? data : []);
        setAnnouncementsError('');
      } catch (loadError) {
        if (cancelled) return;
        setAnnouncementsError(loadError.message || 'Failed to load announcements.');
      } finally {
        fetching = false;
        if (!cancelled) setAnnouncementsLoading(false);
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') loadAnnouncements();
    };
    loadAnnouncements();
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('pageDataChanged', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('pageDataChanged', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [currentUser?.id]);

  useEffect(() => {
    let active = true;
    let latestRequest = 0;

    async function loadDeadlines() {
      const requestId = ++latestRequest;
      try {
        const data = await deadlineApi.listForStudent();
        if (!active || requestId !== latestRequest) return;
        setDeadlineEvents(Array.isArray(data) ? data : []);
        setDeadlinesError('');
      } catch (loadError) {
        if (active && requestId === latestRequest) setDeadlinesError(loadError.message || 'Failed to load deadlines.');
      } finally {
        if (active && requestId === latestRequest) setDeadlinesLoading(false);
      }
    }

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') {
        setDeadlineNow(Date.now());
        loadDeadlines();
      }
    }

    setDeadlineEvents([]);
    setDeadlinesLoading(true);
    setDeadlinesError('');
    loadDeadlines();
    const poll = setInterval(refreshWhenVisible, 15000);
    const tick = setInterval(() => setDeadlineNow(Date.now()), 1000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(tick);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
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
              {openDeadlines.map((deadline) => {
                const deadlineValue = deadline.closes_at || deadline.deadline_date;
                const [dateLabel, timeLabel] = formatMalaysiaTime(deadlineValue, { compact: true, includeTimezone: false }).split(', ');
                return (
                  <div key={deadline.id} className="dashboard-deadline-row">
                    <div className="dashboard-deadline-heading">
                      <strong>{deadline.title}</strong>
                      {['student_ranking', 'lecturer_ranking_review'].includes(deadline.activity_id) && <small>Round {deadline.application_round || 1}</small>}
                      {ACADEMIC_SUBMISSION_OPTIONS.some(([activity]) => activity === deadline.activity_id) && <small>
                        {deadline.project_phase ? `Academic Project ${deadline.project_phase}` : 'Academic Projects 1 & 2'}
                      </small>}
                    </div>
                    <div className="dashboard-deadline-meta">
                      <Badge tone="green">Open</Badge>
                      <time className="dashboard-deadline-datetime" dateTime={deadlineValue || undefined}>
                        <span>{dateLabel}</span>
                        {timeLabel && <span>{timeLabel}</span>}
                      </time>
                    </div>
                  </div>
                );
              })}
              {deadlinesLoading && <p className="empty-note">Loading deadlines...</p>}
              {deadlinesError && <p className="empty-note">{deadlinesError}</p>}
              {!deadlinesLoading && !deadlinesError && openDeadlines.length === 0 && (
                <p className="empty-note">No deadlines are open right now.</p>
              )}
            </div>
          </Card>

          <div className="dashboard-mini-grid dashboard-mini-grid-two">
            <Card className="dashboard-mini-card">
              <span>Profile Completion</span>
              <div className="dashboard-mini-value">
                <strong>{Number.isFinite(profilePercent) ? `${profilePercent}%` : '—'}</strong>
                {profileMessage && <p>{profileMessage}</p>}
              </div>
              <button className="ghost-btn small" onClick={() => setCurrentPage('profile')}>View profile</button>
            </Card>
            <Card className="dashboard-mini-card">
              <span>Ranked Projects</span>
              <div className="dashboard-mini-value">
                <strong>{!rankingLoading && !rankingError && currentRound ? `${rankingCount} / ${RANKING_CHOICE_LIMIT}` : '—'}</strong>
                {rankingMessage && <p>{rankingMessage}</p>}
              </div>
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
              {matchesLoading && <p className="empty-note">Loading project matches...</p>}
              {matchesRefreshing && <p className="empty-note" role="status">Updating project matches...</p>}
              {matchesError && <p className="empty-note" role="status">{matches.length ? 'Unable to refresh project matches. Showing your last results.' : matchesError}</p>}
              {!matchesLoading && !matchesError && !matches.length && <p className="empty-note">{profile && !profile.programme?.trim()
                ? 'Add your programme in My Profile to see project matches.' : 'No projects with free places in your department yet.'}</p>}
              {matches.map(project => (
                <button key={project.id} type="button" className="simple-match-row" onClick={() => setCurrentPage('browseProjectDetail', { titleId: project.id })}>
                  <div>
                    <strong>{project.title}</strong>
                    <span>{project.lecturer_name}</span>
                  </div>
                  <div className="simple-match-score">
                    <strong>{project.score}%</strong>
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
const RANKING_DRAFT_CACHE_KEY = 'studentRankingDraftCache';
const PENDING_RANKING_CHOICE_CACHE_KEY = 'studentPendingRankingChoice';
const RANKING_CHOICE_LIMIT = 5;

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

function getRankingDraftCacheKey(currentUser, round) {
  return `${getStudentScopedCacheKey(RANKING_DRAFT_CACHE_KEY, currentUser)}:round-${round || 1}`;
}

function normalizeRankingChoices(value) {
  const choices = Array.isArray(value) ? value : [];
  return Array.from({ length: RANKING_CHOICE_LIMIT }, (_, index) => {
    const choice = choices[index];
    if (typeof choice === 'string' && choice) return { title: choice };
    if (typeof choice?.title === 'string' && choice.title) return { id: choice.id, title: choice.title, supervisor: choice.supervisor };
    return null;
  });
}

// Drafts were once kept only in the browser. Read one so it can be moved to the student's account.
function readBrowserRankingDraft(currentUser, round) {
  let draft = readLocalCache(getRankingDraftCacheKey(currentUser, round), null);
  if (draft === null && round === 1) {
    draft = readLocalCache(getStudentScopedCacheKey(RANKING_DRAFT_CACHE_KEY, currentUser), null);
  }
  const choices = Array.isArray(draft) ? draft : draft?.choices;
  return Array.isArray(choices) ? normalizeRankingChoices(choices) : null;
}

function removeBrowserRankingDraft(currentUser, round) {
  removeLocalCache(getRankingDraftCacheKey(currentUser, round));
  if (round === 1) removeLocalCache(getStudentScopedCacheKey(RANKING_DRAFT_CACHE_KEY, currentUser));
}

function filterChoicesByAvailableTitles(choices, titles) {
  return choices.filter(choice => findRankingChoice(choice, titles));
}

function findRankingChoice(choice, titles) {
  if (!choice) return undefined;
  return titles.find(title => choice.id == null ? title.title === choice.title : isSameTitleId(title.id, choice.id));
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

function buildChoicesFromRankings(rankings) {
  const savedChoices = normalizeRankingChoices([]);

  rankings.forEach((ranking) => {
    const index = Number(ranking.rank_position) - 1;
    if (index >= 0 && index < RANKING_CHOICE_LIMIT) {
      savedChoices[index] = { id: ranking.fyp_title_id, title: ranking.project_title, supervisor: ranking.supervisor_name };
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

function getProjectRankingMessage(policy) {
  if (policy.status === 'Policy unavailable') return 'Unable to check submission deadlines.';

  const messages = {
    'The submission cutoff has been reached.': 'The application deadline has passed.',
    'The closing time has been reached.': 'The application deadline has passed.',
    'The opening time has not been reached.': 'Applications are not open yet.',
    'Ranking is locked. Lecturer review has started.': 'Applications are close.',
  };

  return messages[policy.reason] || policy.reason;
}

export function BrowseProjects({ currentUser, setCurrentPage, routeParams = {}, detailBackPage = 'browse' }) {
  const linkedTitleId = routeParams.titleId;
  const location = useLocation();
  const titlePreview = location.state?.rankedTitlePreview;
  const previewTitle = currentUser?.id != null && titlePreview?.studentId === currentUser.id
    && isSameTitleId(titlePreview.titleId, linkedTitleId) ? titlePreview.title : '';
  const { getPolicy } = useActivityPolicies();
  const rankingPolicy = getPolicy('student_ranking');
  const [query, setQuery] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [projectPage, setProjectPage] = useState(1);
  const [selectedCategory, setSelectedCategory] = useState('Software Engineering');
  const [selectedSupervisor, setSelectedSupervisor] = useState('All');
  const [selectedDetailProject, setDetailProject] = useState(null);
  const projectListScroll = useRef(null);
  const projectTableRef = useRef(null);
  const [approvedProjects, setApprovedProjects] = useState(() => {
    const prefetched = linkedTitleId && fypTitleApi.getCachedStudentTitleDetails(linkedTitleId);
    return prefetched ? [convertApprovedTitle(prefetched)] : [];
  });
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState('');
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

const detailProject = linkedTitleId
  ? projectsWithSuitability.find(project => String(project.id) === String(linkedTitleId))
  : projectsWithSuitability.find(project => project.id === selectedDetailProject?.id) || selectedDetailProject;
const activeDetailId = linkedTitleId ?? detailProject?.id;

useLayoutEffect(() => {
  if (activeDetailId) {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } else if (projectListScroll.current) {
    const { top, left, tableLeft } = projectListScroll.current;
    if (projectTableRef.current) projectTableRef.current.scrollLeft = tableLeft;
    window.scrollTo({ top, left, behavior: 'instant' });
    projectListScroll.current = null;
  }
}, [activeDetailId]);

function openProjectDetails(project) {
  projectListScroll.current = {
    top: window.scrollY,
    left: window.scrollX,
    tableLeft: projectTableRef.current?.scrollLeft || 0,
  };
  setDetailProject(project);
}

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
  const allocated = Number(title.allocated_count ?? 0);
  const quota = Number(title.quota ?? 1);
  return {
    id: title.id,
    title: title.title,
    supervisor: title.lecturer_name || 'Unknown Lecturer',

    // For now, use Software Engineering because your lecturer create form
    // does not have project area field yet.
    area: title.department || 'Software Engineering',

    status: allocated >= quota ? 'Full' : 'Open',
    allocated,
    studentNames: title.student_names || [],
    quota,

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

async function loadApprovedProjects(isActive) {
  setProjectsLoading(true);
  setProjectsError('');
  const cachedTitles = linkedTitleId ? [] : readSessionCache(APPROVED_TITLES_CACHE_KEY, []);

  if (cachedTitles.length > 0) {
    const converted = cachedTitles.map(convertApprovedTitle);
    setApprovedProjects(converted);
  }

  try {
    const data = linkedTitleId
      ? [await fypTitleApi.getStudentTitleDetails(linkedTitleId)]
      : await fypTitleApi.getApprovedTitlesForStudent();
    if (!isActive()) return;

    if (!linkedTitleId) writeSessionCache(APPROVED_TITLES_CACHE_KEY, data);

    const converted = data.map(convertApprovedTitle);
    setApprovedProjects(converted);
  } catch (error) {
    if (!isActive()) return;
    setProjectsError(error.message || 'Failed to load FYP title details.');
    if (!linkedTitleId) await showAlert(error.message || 'Failed to load approved FYP titles.', { tone: 'error' });
  } finally {
    if (isActive()) setProjectsLoading(false);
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
  let active = true;
  function loadPage() {
    loadApprovedProjects(() => active);
    loadSuitabilityResults();
    loadStudentProgramme();
  }
  loadPage();
  window.addEventListener('pageDataChanged', loadPage);
  return () => { active = false; window.removeEventListener('pageDataChanged', loadPage); };
}, [linkedTitleId]);

  function isProjectInRankingDepartment(project) {
    if (!project || !studentProgramme || !rankingPolicy.can_submit || rankingPolicy.has_submission) return false;

    return normalizeDepartment(project.area) === normalizeDepartment(studentProgramme);
  }

  function isProjectAllowedForRanking(project) {
    const currentProject = projectsWithSuitability.find(item => item.id === project?.id);
    return !projectsLoading && !projectsError && isProjectInRankingDepartment(currentProject)
      && currentProject.allocated < currentProject.quota;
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
      student_id: currentUser?.id,
      application_round: rankingPolicy.application_round,
    };
    writeSessionCache(PENDING_RANKING_CHOICE_CACHE_KEY, pendingChoice);
    setRankingDialogProject(null);
    setCurrentPage('ranking');
  }

  

  if (linkedTitleId || detailProject) {
    const collaborators = detailProject && getPotentialCollaborators(detailProject);
    const showDetailRankingAction = isProjectInRankingDepartment(detailProject);
    const canAddDetailProjectToRanking = isProjectAllowedForRanking(detailProject);
    const titleWords = detailProject?.title.trim().split(/\s+/) || [];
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
              <button type="button" className="secondary-btn back-inline-btn back-only-btn" aria-label={detailBackPage === 'status' ? 'Back to application results' : 'Back to projects'} onClick={() => linkedTitleId ? setCurrentPage(detailBackPage) : setDetailProject(null)}>←</button>
            </div>
          </div>
        </section>

        <section className="project-details-wrap" aria-busy={projectsLoading && !detailProject}>
          {!detailProject && projectsLoading && previewTitle && (
            <Card className="project-details-card">
              <div className="project-detail-title-row"><h2>{previewTitle}</h2></div>
            </Card>
          )}
          {!detailProject && !projectsLoading && (
            <Card className="project-details-card">
              <p className="empty-note" role="alert">{projectsError || 'Title details were not found.'}</p>
            </Card>
          )}
          {detailProject && <Card className="project-details-card">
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
              <div className="supervisor-detail-row"><strong>Supervisor</strong><span>{detailProject.supervisor}</span></div>
              <div><strong>No of Student</strong><span>{detailProject.allocated}/{detailProject.quota}</span></div>
              <div><strong>Student Name</strong><span>{detailProject.studentNames.length ? detailProject.studentNames.join(', ') : 'Not assigned'}</span></div>
              <div><strong>Potential Collaborators</strong><span>{collaborators.join(', ')}</span></div>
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

            {showDetailRankingAction && (
              <div className="sticky-actions align-right">
                <button type="button" className="primary-btn" disabled={!canAddDetailProjectToRanking}
                  title={detailProject.allocated >= detailProject.quota ? 'This title is full. No remaining places.' : undefined}
                  onClick={() => { if (isProjectAllowedForRanking(detailProject)) setRankingDialogProject(detailProject); }}>Add to ranking</button>
              </div>
            )}
            {!showDetailRankingAction && (
              <div className="form-alert info">
                {!rankingPolicy.can_submit
                  ? getProjectRankingMessage(rankingPolicy)
                  : rankingPolicy.has_submission
                    ? 'Withdraw your submitted preference list before editing it.'
                    : 'You can only rank titles from your department.'}
              </div>
            )}
          </Card>}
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
                    disabled={!isProjectAllowedForRanking(rankingDialogProject)}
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

          <div className="project-table-wrap" ref={projectTableRef}>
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
                  <tr key={project.id} onClick={() => openProjectDetails(project)}>
                    <td>{projectPageStart + index + 1}</td>
                    <td className="project-list-title-cell">{project.title}{project.status === 'Full' && <> <Badge tone="purple">Full</Badge></>}</td>
                    <td>{project.supervisor}</td>
                    <td>{project.allocated} of {project.quota}</td>
                    <td><span className="table-score-pill">{project.suitability}%</span></td>
                    <td>
                      <button type="button" className="table-icon-btn" onClick={(event) => { event.stopPropagation(); openProjectDetails(project); }}>View</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan="6" className="empty-table-message">No project title found.</td>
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
                  <button type="button" className="secondary-btn small project-pagination-arrow" aria-label="Previous page" title="Previous page" disabled={activeProjectPage === 1} onClick={() => setProjectPage(activeProjectPage - 1)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m14 6-6 6 6 6" />
                    </svg>
                  </button>
                  <span aria-live="polite">Page {activeProjectPage} of {projectPageCount}</span>
                  <button type="button" className="secondary-btn small project-pagination-arrow" aria-label="Next page" title="Next page" disabled={activeProjectPage === projectPageCount} onClick={() => setProjectPage(activeProjectPage + 1)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m10 6 6 6-6 6" />
                    </svg>
                  </button>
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
  const { state, loading: pathwayLoading, error } = useApplicationState();
  const pathwayLock = state?.selected_pathway;
  const hasApprovedTitle = !pathwayLoading && !error && Boolean(state?.has_title);
  const blocked = pathwayLoading || Boolean(error) || !state || state.has_title;
  const rankingBlocked = blocked || pathwayLock === 'pathway2' || !state?.ranking_policy?.can_submit;
  const proposalBlocked = blocked || pathwayLock === 'pathway1' || !state?.proposal_policy?.can_submit;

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
          <p>You can only choose one pathway.</p>
        </div>

        {pathwayLoading && <div className="form-alert info">Checking submitted pathway...</div>}
        {!pathwayLoading && error && <div className="form-alert error">{error}</div>}

        <div className={`pathway-choice-grid${hasApprovedTitle ? ' has-approved-title' : ''}`}>
          <div className="pathway-choice-column">
            {!pathwayLoading && state?.ranking_policy && <ActivityDeadlineNotice policy={state.ranking_policy} showReason={false} deadlineOnly />}
            <button
              type="button"
              className="pathway-choice-card"
              disabled={rankingBlocked}
              onClick={() => setCurrentPage('ranking')}
            >
              <span>Lecturer Titles</span>
              <strong>Pathway 1 - Rank up to 5 preferred FYP titles</strong>
              <small>Choose 5 approved FYP titles from your department.</small>
              {rankingBlocked && !pathwayLoading && <PathwayLockOverlay />}
            </button>
            {!pathwayLoading && state?.ranking_policy && <ActivityDeadlineReason policy={state.ranking_policy} showReason={!state.has_title} />}
          </div>

          <div className="pathway-choice-column">
            {!pathwayLoading && state?.proposal_policy && <ActivityDeadlineNotice policy={state.proposal_policy} showReason={false} deadlineOnly />}
            <button
              type="button"
              className="pathway-choice-card"
              disabled={proposalBlocked}
              onClick={() => setCurrentPage('proposal')}
            >
              <span>Propose Own Title</span>
              <strong>Pathway 2 - Submit your own FYP title</strong>
              <small>Choose up to 5 different supervisors and submit 1 title to each supervisor.</small>
              {proposalBlocked && !pathwayLoading && <PathwayLockOverlay />}
            </button>
            {!pathwayLoading && state?.proposal_policy && <ActivityDeadlineReason policy={state.proposal_policy} showReason={!state.has_title} />}
          </div>
          {hasApprovedTitle && (
            <InformationNotice className="pathway-approved-title-notice">
              You already have an approved title. Further applications are not allowed.
            </InformationNotice>
          )}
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
    applicationRound: proposal.application_round || 1,
    decisionReason: proposal.decision_reason || '',
    submittedOn: formatProposalDisplayDate(proposal.submitted_at),
  };
}

// Shows about the first third, e.g. 23052865 becomes 230*****. Display only: the API still sends the full number.
function maskMatricNumber(matricNumber) {
  if (!matricNumber) return '';
  const visibleLength = Math.round(matricNumber.length / 3);
  return matricNumber.slice(0, visibleLength) + '*'.repeat(matricNumber.length - visibleLength);
}

function convertProposalLecturer(lecturer) {
  return {
    id: lecturer.id,
    name: lecturer.name,
    initials: lecturer.initials,
    profilePictureUrl: lecturer.profile_picture_url || '',
    department: lecturer.department,
    field: lecturer.field,
    email: lecturer.email,
    proposalQuota: lecturer.proposal_quota,
    acceptedScope: lecturer.accepted_scope,
    expectedLevel: lecturer.expected_level,
    submissions: (lecturer.submissions || []).map((submission) => ({
      id: submission.id,
      studentMatricNumber: submission.student_matric_number?.trim(),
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
  const rankingRound = rankingPolicy.application_round;
  const [rankingSubmission, setRankingSubmission] = useState(null);
  const [choices, setChoices] = useState(() => normalizeRankingChoices([]));
  const [draftSaved, setDraftSaved] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [rankingTitles, setRankingTitles] = useState([]);
  const [rankingPopupMessage, setRankingPopupMessage] = useState('');
  const [rankingError, setRankingError] = useState('');
  const [rankingFieldErrors, setRankingFieldErrors] = useState({});
  const rankingChoicesRef = useRef(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingBlockedByProposal, setRankingBlockedByProposal] = useState(false);
  const [profileMissingFields, setProfileMissingFields] = useState(null);
  const rankingReady = rankingSubmission?.round === rankingRound && Boolean(rankingRound);
  const submittedRankings = rankingReady ? rankingSubmission.rows : [];
  const savedSubmission = submittedRankings.length > 0;
  const choicesLocked = savedSubmission || !rankingReady || rankingLoading || draftSaving;

  function saveRankingDraftChoices(nextChoices) {
    return applicationApi.saveMyRankingDraft(nextChoices.map(choice => choice?.id ?? null), rankingRound);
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

  useEffect(() => {
    if (!rankingRound || currentUser?.id == null) return;
    let active = true;

    async function loadRankingPageData() {
      setRankingSubmission(null);
      setRankingError('');
      setRankingFieldErrors({});
      setRankingBlockedByProposal(false);
      try {
        const [profile, existingOwnProposals, approvedTitles, rows, accountDraft] = await Promise.all([
          studentProfileApi.getMyProfile(), applicationApi.getMyOwnProposals(),
          fypTitleApi.getApprovedTitlesForStudent(), applicationApi.getMyRankings(rankingRound),
          applicationApi.getMyRankingDraft(rankingRound),
        ]);
        if (!active) return;
        if (!Array.isArray(rows)) throw new Error('Unable to verify submitted rankings.');

        setProfileMissingFields(profile.submission_missing_fields || []);
        if (Array.isArray(existingOwnProposals) && existingOwnProposals.some(proposal => !['Rejected', 'Withdrawn'].includes(proposal.status))) {
          setRankingBlockedByProposal(true);
          setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
          return;
        }

        writeSessionCache(APPROVED_TITLES_CACHE_KEY, approvedTitles);
        const cachedScores = readSessionCache(SUITABILITY_CACHE_KEY, {});
        const availableTitles = filterAvailableTitlesByProgramme(approvedTitles, profile.programme);
        const titles = availableTitles.map(title => convertRankingTitle(title, cachedScores));
        const browserDraft = !rows.length && !accountDraft.choices ? readBrowserRankingDraft(currentUser, rankingRound) : null;
        const draft = normalizeRankingChoices(accountDraft.choices
          || browserDraft?.map(choice => findRankingChoice(choice, approvedTitles) || null));
        let draftPersisted = Boolean(accountDraft.choices);
        let draftNeedsSaving = Boolean(browserDraft);
        const pending = readSessionCache(PENDING_RANKING_CHOICE_CACHE_KEY, null);
        if (pending?.student_id === currentUser.id && pending.application_round === rankingRound) {
          const project = !rows.length && isValidPendingRankingChoice(pending)
            && titles.find(title => isSameTitleId(title.id, pending.fyp_title_id));
          if (project) {
            for (let index = 0; index < draft.length; index += 1) {
              if (isSameTitleId(findRankingChoice(draft[index], titles)?.id, project.id)) draft[index] = null;
            }
            draft[Number(pending.choice) - 1] = project;
            draftNeedsSaving = true;
            setRankingPopupMessage(getPendingRankingMessage(pending));
          }
          sessionStorage.removeItem(PENDING_RANKING_CHOICE_CACHE_KEY);
        }
        if (draftNeedsSaving) {
          try {
            await saveRankingDraftChoices(draft);
            draftPersisted = true;
            if (browserDraft) removeBrowserRankingDraft(currentUser, rankingRound);
          } catch (error) {
            draftPersisted = false;
            if (active) setRankingError(error.message || 'Unable to save your draft.');
          }
          if (!active) return;
        }
        setRankingTitles(titles);
        setChoices(draft);
        setDraftSaved(draftPersisted);
        setRankingSubmission({ round: rankingRound, rows });

        suitabilityApi.getMyProjectSuitability().then(results => {
          if (!active) return;
          const scores = buildSuitabilityMap(results);
          writeSessionCache(SUITABILITY_CACHE_KEY, scores);
          setRankingTitles(availableTitles.map(title => convertRankingTitle(title, scores)));
        }).catch(error => console.error('Failed to load suitability scores:', error));
      } catch (error) {
        if (active) setRankingError(error.message || 'Failed to load ranking page data.');
      }
    }

    loadRankingPageData();
    return () => { active = false; };
  }, [rankingRound, currentUser?.id]);

  useEffect(() => {
    if (!rankingReady || rankingLoading || typeof rankingPolicy.has_submission !== 'boolean' || rankingPolicy.has_submission === savedSubmission) return;
    let active = true;
    applicationApi.getMyRankings(rankingRound).then(rows => {
      if (active && Array.isArray(rows)) setRankingSubmission({ round: rankingRound, rows });
    }).catch(error => { if (active) setRankingError(error.message || 'Unable to verify submitted rankings.'); });
    return () => { active = false; };
  }, [rankingReady, rankingRound, rankingLoading, rankingPolicy.has_submission, savedSubmission]);

  const displayedChoices = savedSubmission ? buildChoicesFromRankings(submittedRankings) : choices;
  const selectedTitles = choices.filter(Boolean);
  const selectedProjects = selectedTitles.map(choice => findRankingChoice(choice, rankingTitles));
  const canSubmit = !choicesLocked && selectedTitles.length > 0 && selectedProjects.every(Boolean)
    && new Set(selectedProjects.map(project => project.id)).size === selectedProjects.length
    && profileMissingFields?.length === 0 && rankingPolicy.can_submit;
  const rankingBadge = savedSubmission ? 'Submitted' : draftSaved ? 'Draft saved' : canSubmit ? 'Ready to submit' : null;

  function updateChoice(index, project) {
    if (choicesLocked) return;
    setRankingPopupMessage('');
    setRankingError('');

    if (project && choices.some((choice, choiceIndex) => choiceIndex !== index && isSameTitleId(findRankingChoice(choice, rankingTitles)?.id, project.id))) {
      setRankingFieldErrors((current) => ({ ...current, [index]: 'Duplicate FYP titles are not allowed.' }));
      rankingChoicesRef.current?.querySelector(`[data-ranking-choice="${index}"]`)?.focus();
      return;
    }
    if (project !== findRankingChoice(choices[index], rankingTitles)) setDraftSaved(false);
    setChoices((current) => current.map((choice, choiceIndex) => choiceIndex === index ? project : choice));
    setRankingFieldErrors((current) => {
      const next = { ...current };
      delete next[index];
      if (project && next[0] === 'Please select at least 1 FYP title.') delete next[0];
      return next;
    });
  }

  async function handleSaveDraft() {
    if (choicesLocked) return;
    setRankingPopupMessage('');
    setRankingError('');

    if (rankingBlockedByProposal) {
      setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
      return;
    }
    setDraftSaving(true);
    try {
      await saveRankingDraftChoices(choices);
      setDraftSaved(true);
      setRankingPopupMessage('Draft saved successfully.');
    } catch (error) {
      setRankingError(error.message || 'Unable to save your draft.');
    } finally {
      setDraftSaving(false);
    }
  }

  async function handleSubmitFinalRanking() {
    if (choicesLocked) return;
    try {
      setRankingPopupMessage('');
      setRankingError('');

      if (rankingBlockedByProposal) {
        setRankingError('You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.');
        return;
      }

      if (!rankingPolicy.can_submit) {
        setRankingError(rankingPolicy.reason);
        return;
      }
      if (profileMissingFields?.length !== 0) return;

      const nextFieldErrors = {};
      const seenTitleIds = new Set();
      if (!selectedTitles.length) nextFieldErrors[0] = 'Please select at least 1 FYP title.';
      choices.forEach((choice, index) => {
        if (!choice) return;
        const titleId = Number(findRankingChoice(choice, rankingTitles)?.id);
        if (!titleId) nextFieldErrors[index] = 'This title is unavailable. Select another title or clear this choice.';
        else if (seenTitleIds.has(titleId)) nextFieldErrors[index] = 'Duplicate FYP titles are not allowed.';
        seenTitleIds.add(titleId);
      });
      setRankingFieldErrors(nextFieldErrors);
      if (Object.keys(nextFieldErrors).length) {
        rankingChoicesRef.current?.querySelector(`[data-ranking-choice="${Object.keys(nextFieldErrors)[0]}"]`)?.focus();
        return;
      }

      const rankedTitleIds = selectedProjects.map(project => Number(project.id));

      setRankingLoading(true);

      const currentProfile = await studentProfileApi.getMyProfile();
      const missingFields = currentProfile.submission_missing_fields || [];
      setProfileMissingFields(missingFields);
      if (missingFields.length) {
        return;
      }

      const { rankings } = await applicationApi.submitMyRankings(rankedTitleIds, rankingRound);
      confirmPathway?.('ranking');

      setRankingSubmission({ round: rankingRound, rows: rankings });
      setChoices(normalizeRankingChoices([]));
      setDraftSaved(false);
      setRankingPopupMessage('Submitted successfully.');
    } catch (error) {
      setRankingError(error.message || 'Failed to submit ranking.');
      await refreshPolicies();
    } finally {
      setRankingLoading(false);
    }
  }

  async function withdrawRanking() {
    if (!savedSubmission || rankingLoading || !rankingPolicy.can_submit) return;
    if (!(await confirmAction('Withdraw your submitted preference list?', { confirmLabel: 'Withdraw', tone: 'danger' }))) return;
    setRankingLoading(true);
    try {
      // The server puts the withdrawn choices back into the saved draft.
      const { rankings } = await applicationApi.deleteMyRankings(rankingRound);
      setChoices(buildChoicesFromRankings(rankings?.length ? rankings : submittedRankings));
      setDraftSaved(Boolean(rankings?.length));
      setRankingSubmission({ round: rankingRound, rows: [] });
      setRankingError('');
      setRankingFieldErrors({});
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
        {rankingError && (
          <div className="form-alert error">
            {rankingError}
          </div>
        )}

        {profileMissingFields?.length > 0 && !rankingBlockedByProposal && (
          <div className="form-alert error" role="alert">
            Please fill in and complete My Profile first.
          </div>
        )}

        {!rankingBlockedByProposal && <Card className="preference-card">
          <div className="preference-heading">
            <h2>Preference list</h2>

            {rankingReady && rankingBadge && <Badge tone={rankingBadge === 'Ready to submit' ? 'blue' : 'green'}>
              {rankingBadge}
            </Badge>}
          </div>

          <div ref={rankingChoicesRef}>
            <div className="preference-choice-heading"><span>Choice</span><span>Title</span></div>
            {displayedChoices.map((choice, index) => (
              <PreferenceSelect
                key={index}
                label={`Choice ${index + 1}`}
                value={choice}
                options={rankingTitles}
                selectedProjects={selectedProjects}
                error={rankingFieldErrors[index]}
                choiceIndex={index}
                disabled={choicesLocked}
                onChange={(project) => updateChoice(index, project)}
              />
            ))}
          </div>

          <div className="sticky-actions align-right">
            {savedSubmission ? (
              <button type="button" className="secondary-btn" disabled={!rankingPolicy.can_submit || rankingLoading} onClick={withdrawRanking}>
                Withdraw
              </button>
            ) : (
              <>
                <button type="button" className="secondary-btn" disabled={choicesLocked} onClick={handleSaveDraft}>
                  Save Draft
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={choicesLocked || !rankingPolicy.can_submit || profileMissingFields?.length !== 0}
                  onClick={handleSubmitFinalRanking}
                >
                  {rankingLoading ? 'Submitting...' : 'Submit'}
                </button>
              </>
            )}
          </div>
        </Card>}
      </section>

      {rankingPopupMessage && (
        <div className="ranking-choice-modal-backdrop system-message-backdrop" role="presentation" onMouseDown={() => setRankingPopupMessage('')}>
          <div
            className="ranking-choice-modal ranking-feedback-modal system-message-popup"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ranking-feedback-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p id="ranking-feedback-modal-title" className="system-message-text">{rankingPopupMessage}</p>
            {rankingPopupMessage.startsWith('Title added to Choice ') && (
              <p className="system-message-content">Review and submit your ranking to confirm the changes.</p>
            )}
            <div className="ranking-feedback-actions applicant-decision-footer">
              <button type="button" className="applicant-decision-confirm" onClick={() => setRankingPopupMessage('')}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function PreferenceSelect({ label, value, options, selectedProjects, onChange, error, choiceIndex, disabled }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef(null);

  const selectedProject = findRankingChoice(value, options) || value;
  const placeholder = disabled ? 'No title selected' : 'Select project title';

  const filteredOptions = options.filter((project) => {
    const text = `${project.title} ${project.supervisor}`.toLowerCase();
    return text.includes(search.toLowerCase().trim());
  });

  useEffect(() => {
    if (disabled) setIsOpen(false);
    if (!isOpen || disabled) return undefined;

    function handleOutsideClick(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, disabled]);

  function openMenu() {
    setSearch('');
    setIsOpen(true);
  }

  function selectProject(project) {
    onChange(project);
    setSearch('');
    setIsOpen(false);
  }

  return (
    <div className={`preference-field${error ? ' field-invalid' : ''}`} ref={dropdownRef}>
      <label>{label.replace('Choice ', '')}</label>

      <button
        type="button"
        className={isOpen ? 'preference-control open' : 'preference-control'}
        aria-label={`${label}: ${selectedProject?.title || placeholder}`}
        data-ranking-choice={choiceIndex}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `ranking-choice-${choiceIndex}-error` : undefined}
        disabled={disabled}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
      >
        <div className="preference-title-line">
          <span>{selectedProject?.title || placeholder}</span>
          {selectedProject?.suitability != null && <span className="preference-score-tag">{selectedProject.suitability}%</span>}
        </div>
        {selectedProject?.supervisor ? <small>{selectedProject.supervisor}</small>
          : !disabled && !selectedProject && <small>Click to search and choose a project</small>}
        {!disabled && <b aria-hidden="true">▾</b>}
      </button>

      {error && <small id={`ranking-choice-${choiceIndex}-error`} className="field-error">{error}</small>}

      {isOpen && !disabled && (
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
            {value && <button type="button" className="preference-option" onClick={() => selectProject(null)}>Clear choice</button>}
            {filteredOptions.length === 0 && <div className="preference-empty">No matching project title found.</div>}
            {filteredOptions.map((project) => {
              const isUsed = selectedProjects.some(choice => isSameTitleId(choice?.id, project.id))
                && !isSameTitleId(selectedProject?.id, project.id);
              return (
                <button
                  type="button"
                  key={project.id}
                  className={isUsed ? 'preference-option disabled' : 'preference-option'}
                  disabled={isUsed}
                  onClick={() => selectProject(project)}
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
  const { getPolicy, refresh: refreshPolicies } = useActivityPolicies();
  const profilePolicy = getPolicy('student_profile');
  // Only a known closed window locks the form. A failed deadline refresh must not
  // interrupt typing, because the server checks the window again on every change.
  const profileWindow = ['Closed', 'Not open yet'].includes(profilePolicy.status)
    ? profilePolicy.status : deadlineWindowStatus({ ...profilePolicy, status: '' });
  const profileLocked = profileWindow !== 'Open';
  const profileFormRef = useRef(null);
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
  const [profileFieldErrors, setProfileFieldErrors] = useState({});
  const [missingProfileFields, setMissingProfileFields] = useState([]);

  function getMissingProfileFields(missingFields = []) {
    const labels = {
      'full name': 'full_name',
      'matric number': 'matric_number',
      programme: 'programme',
      'CGPA': 'cgpa',
      'CGPA (0 to 4)': 'cgpa',
      'tools proficiency': 'tools_proficiency',
      'technical skills': 'technical_skills',
      'completed courses': 'completed_courses',
      'previous projects, internship tasks, or research experience': 'project_experience',
    };
    return missingFields.filter((label) => labels[label]).map((label) => labels[label]);
  }

  function getProfileFieldState(field) {
    return { error: profileFieldErrors[field], invalid: missingProfileFields.includes(field) };
  }

  useEffect(() => {
    loadProfile();
    loadDocuments();
  }, []);

  useEffect(() => {
    if (!profileLocked) return;
    // Unsaved edits can no longer be saved, so show the profile that was saved.
    loadProfile();
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [profileLocked]);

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

  function updateProfileField(field, value, valid = true) {
    setProfileForm((current) => ({
      ...current,
      [field]: value,
    }));
    const corrected = field === 'cgpa'
      ? valid && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 4
      : Boolean(value.trim());
    if (corrected) {
      setProfileFieldErrors((current) => ({ ...current, [field]: '' }));
      setMissingProfileFields((current) => current.filter((name) => name !== field));
    }
  }

  function fillProfileFromBackend(profile) {
  setProfileFieldErrors({});
  setMissingProfileFields(getMissingProfileFields(profile.submission_missing_fields));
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
  const invalidInputs = ['cgpa'].map((field) => profileFormRef.current?.querySelector(`[name="${field}"]`)).filter((input) => input && !input.validity.valid);
  if (invalidInputs.length) {
    setProfileFieldErrors((current) => ({
      ...current,
      ...Object.fromEntries(invalidInputs.map((input) => [input.name, getFieldValidationMessage(input, 'CGPA')])),
    }));
    invalidInputs[0].focus();
    return;
  }
  setIsSaving(true);

  try {
    const updatedProfile = await studentProfileApi.updateMyProfile({
      full_name: profileForm.full_name,
      matric_number: profileForm.matric_number,
      programme: profileForm.programme,
      cgpa: profileForm.cgpa === '' ? null : Number(profileForm.cgpa),
      tools_proficiency: profileForm.tools_proficiency,
      technical_skills: formatLinesToCommaText(profileForm.technical_skills),
      completed_courses: formatLinesToCommaText(profileForm.completed_courses),
      project_experience: profileForm.project_experience,
    });

    fillProfileFromBackend(updatedProfile);

    // Clear old suitability because profile has changed
    sessionStorage.removeItem(SUITABILITY_CACHE_KEY);
    sessionStorage.removeItem(APPROVED_TITLES_CACHE_KEY);

    const storedUser = JSON.parse(sessionStorage.getItem('fypAuthUser') || 'null');

    if (storedUser) {
      const nameParts = (updatedProfile.full_name || '').trim().split(' ');

      const updatedUser = {
        ...storedUser,
        first_name: nameParts[0] || storedUser.first_name,
        last_name: nameParts.slice(1).join(' ') || '',
        full_name: updatedProfile.full_name || '',
      };

      authStorage.updateUser(updatedUser);
    }

    setMessage('Profile saved successfully.');
  } catch (err) {
    if (err.status === 409) refreshPolicies();
    const fields = Object.fromEntries(Object.keys(profileForm).map((field) => [field, field]));
    const inputErrors = getApiFieldErrors(err, fields);
    if (typeof err.detail === 'string' && err.detail.startsWith('Keep your submitted application profile complete: ')) {
      const missingLabels = ['full name', 'matric number', 'programme', 'CGPA (0 to 4)', 'tools proficiency', 'technical skills', 'completed courses', 'previous projects, internship tasks, or research experience'];
      setMissingProfileFields(getMissingProfileFields(missingLabels.filter((label) => err.detail.includes(label))));
      setError('Complete the required fields (*) before saving your submitted profile.');
      focusFirstInvalid(profileFormRef);
      return;
    }
    if (Object.keys(inputErrors).length) {
      setProfileFieldErrors((current) => ({ ...current, ...inputErrors }));
      focusFirstInvalid(profileFormRef);
    } else setError(err.message || 'Failed to save profile.');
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
      setProfileFieldErrors((current) => ({ ...current, profile_picture: 'Please choose a PNG, JPG, JPEG, or WEBP image.' }));
      event.target.value = '';
      profileFormRef.current?.querySelector('.profile-picture-camera')?.focus();
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProfileFieldErrors((current) => ({ ...current, profile_picture: 'Profile picture size cannot exceed 5 MB.' }));
      event.target.value = '';
      profileFormRef.current?.querySelector('.profile-picture-camera')?.focus();
      return;
    }
    setProfileFieldErrors((current) => ({ ...current, profile_picture: '' }));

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
      setMessage('Profile picture updated successfully.');
    } catch (uploadError) {
      const inputErrors = getApiFieldErrors(uploadError, { file: 'profile_picture' });
      if (uploadError.status === 400 && ['Please upload a PNG, JPG, JPEG, or WEBP image.', 'Please choose an image.', 'Profile picture size cannot exceed 5 MB.', 'The selected file is not a valid profile picture.'].includes(uploadError.message)) {
        inputErrors.profile_picture = uploadError.message;
      }
      if (inputErrors.profile_picture) {
        setProfileFieldErrors((current) => ({ ...current, ...inputErrors }));
        profileFormRef.current?.querySelector('.profile-picture-camera')?.focus();
      } else setError(uploadError.message || 'Failed to upload profile picture.');
    } finally {
      setIsUploadingProfilePicture(false);
    }
  }

  async function handleRemoveProfilePicture() {
    if (!(await confirmAction('Remove your current profile picture?', { confirmLabel: 'Remove', tone: 'danger' }))) return;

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
      setMessage('Profile picture removed successfully.');
    } catch (removeError) {
      setError(removeError.message || 'Failed to remove profile picture.');
    } finally {
      setIsRemovingProfilePicture(false);
    }
  }

  function handleDocumentSelection(event) {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const fileError = !['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg'].includes(extension)
      ? 'Please choose a PDF, DOCX, TXT, PNG, JPG, or JPEG file.'
      : file.size > 10 * 1024 * 1024 ? 'File size cannot exceed 10 MB.' : '';
    setProfileFieldErrors((current) => ({ ...current, document: fileError }));
    setSelectedFile(fileError ? null : file);
    if (fileError) {
      event.target.value = '';
      event.target.focus();
    }
  }

  async function handleUploadDocument() {
    setError('');
    setMessage('');

    if (!selectedFile) {
      setProfileFieldErrors((current) => ({ ...current, document: 'Please choose a document first.' }));
      fileInputRef.current?.focus();
      return;
    }
    setProfileFieldErrors((current) => ({ ...current, document: '' }));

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
      if (err.status === 409) refreshPolicies();
      const inputErrors = getApiFieldErrors(err, { file: 'document' });
      if (err.status === 400 && ['Please upload a file.', 'Unsupported file format. Please upload PDF, DOCX, TXT, PNG, JPG, or JPEG only.', 'File size cannot exceed 10 MB.'].includes(err.message)) inputErrors.document = err.message;
      if (inputErrors.document) {
        setProfileFieldErrors((current) => ({ ...current, ...inputErrors }));
        fileInputRef.current?.focus();
      } else setError(err.message || 'Failed to upload document.');
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDeleteDocument(documentId) {
  const confirmed = await confirmAction('Delete this document?', { confirmLabel: 'Delete', tone: 'danger' });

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
    if (err.status === 409) refreshPolicies();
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
      <PageHeader title="My Profile" />

      {profileLocked && <InformationNotice>
        {profileWindow === 'Closed'
          ? 'The profile deadline has passed, so your details and documents can no longer be changed. Contact the FYP coordinator if something needs correcting.'
          : 'You can edit your details and documents once the profile window opens.'}
      </InformationNotice>}

      {error && <div className="form-alert error">{error}</div>}
      {message && <div className="form-alert success">{message}</div>}
      <div className="two-column wide-left student-profile-form-layout" ref={profileFormRef}>
        <Card>
          <fieldset className="profile-edit-fields" disabled={profileLocked}>
          <div className="form-grid">
            <Field label="Full name" required {...getProfileFieldState('full_name')}>
              <input
                name="full_name"
                value={profileForm.full_name}
                onChange={(event) => updateProfileField('full_name', event.target.value)}
              />
            </Field>

            <Field label="Matric number" required {...getProfileFieldState('matric_number')}>
              <input
                name="matric_number"
                value={profileForm.matric_number}
                onChange={(event) => updateProfileField('matric_number', event.target.value)}
              />
            </Field>

            <Field label="Programme" required {...getProfileFieldState('programme')}>
              <select
                name="programme"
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

            <Field label="CGPA" required {...getProfileFieldState('cgpa')}>
              <input
                name="cgpa"
                type="number"
                min="0"
                max="4"
                step="0.01"
                value={profileForm.cgpa}
                onChange={(event) => updateProfileField('cgpa', event.target.value, event.target.validity.valid)}
              />
            </Field>

            <Field label="Email">
              <input
                name="email"
                type="email"
                value={currentUser?.email || profileForm.email}
                readOnly
              />
            </Field>

            <Field label="Tools Proficiency" required {...getProfileFieldState('tools_proficiency')}>
              <input
                name="tools_proficiency"
                value={profileForm.tools_proficiency}
                onChange={(event) => updateProfileField('tools_proficiency', event.target.value)}
              />
            </Field>
          </div>

          <div className="profile-two-textarea-row">
  <Field label="Technical skills" required {...getProfileFieldState('technical_skills')}>
    <textarea
      name="technical_skills"
      ref={technicalSkillsRef}
      className="organized-textarea auto-height-textarea"
      value={profileForm.technical_skills}
      onChange={(event) => {
        updateProfileField('technical_skills', event.target.value);
        autoResizeTextarea(event.target);
      }}
    />
  </Field>

  <Field label="Completed courses" required {...getProfileFieldState('completed_courses')}>
    <textarea
      name="completed_courses"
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

<div className={`field project-experience-field${profileFieldErrors.project_experience || missingProfileFields.includes('project_experience') ? ' field-invalid' : ''}`}>
  <span id="profile-experience-label">Previous projects, internship tasks, or research experience<span className="field-required-mark" aria-hidden="true"> *</span></span>
  <textarea
    name="project_experience"
    aria-labelledby="profile-experience-label"
    aria-required={profileForm.project_experience !== NO_PROJECT_EXPERIENCE}
    aria-invalid={profileFieldErrors.project_experience || missingProfileFields.includes('project_experience') ? 'true' : undefined}
    aria-describedby={profileFieldErrors.project_experience ? 'profile-experience-error' : undefined}
    className="organized-textarea"
    rows={5}
    value={profileForm.project_experience === NO_PROJECT_EXPERIENCE ? '' : profileForm.project_experience}
    onChange={(event) => updateProfileField('project_experience', event.target.value)}
    disabled={profileForm.project_experience === NO_PROJECT_EXPERIENCE}
    placeholder="Describe what you did and the outcome."
  />
  <label className="profile-no-experience-choice">
    <input
      type="checkbox"
      checked={profileForm.project_experience === NO_PROJECT_EXPERIENCE}
      onChange={(event) => updateProfileField('project_experience', event.target.checked ? NO_PROJECT_EXPERIENCE : '')}
    />
    I have no previous project, internship, or research experience
  </label>
  {profileFieldErrors.project_experience && <small id="profile-experience-error" className="field-error">{profileFieldErrors.project_experience}</small>}
</div>
          </fieldset>

<Field label="Upload Documents" error={profileFieldErrors.document} errorId="profile-document-error">
  <div className="upload-documents-layout">
    <div className="upload-documents-column">
      <div className="native-upload-row">
        <input
  ref={fileInputRef}
  type="file"
  accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
  onChange={handleDocumentSelection}
  disabled={profileLocked}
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
                disabled={profileLocked || deletingDocumentId === doc.id}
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
      disabled={profileLocked || isSaving || isUploading}
    >
      {isUploading ? 'Uploading...' : 'Upload'}
    </button>
  </div>
</Field>
          <div className="student-profile-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={handleSaveProfile}
              disabled={profileLocked || isSaving || isUploading}
            >
              {isSaving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </Card>

        <aside className="student-profile-sidebar">
          <div className={`profile-picture-standalone${profileFieldErrors.profile_picture ? ' field-invalid' : ''}`}>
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
                aria-invalid={profileFieldErrors.profile_picture ? 'true' : undefined}
                aria-describedby={profileFieldErrors.profile_picture ? 'profile-picture-error' : undefined}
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
                aria-invalid={profileFieldErrors.profile_picture ? 'true' : undefined}
                aria-describedby={profileFieldErrors.profile_picture ? 'profile-picture-error' : undefined}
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
            {profileFieldErrors.profile_picture && <small id="profile-picture-error" className="field-error">{profileFieldErrors.profile_picture}</small>}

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
          {profilePolicy.closes_at && <ActivityDeadlineNotice policy={{ ...profilePolicy, status: profileWindow }} showReason={false} />}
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
  const [previewLecturerId, setPreviewLecturerId] = useState(null);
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
  const loadedProposalRound = useRef(null);
  const supervisorListScroll = useRef(null);
  const supervisorTableRef = useRef(null);
  const [proposalSubmitting, setProposalSubmitting] = useState(false);
  const [proposalWithdrawing, setProposalWithdrawing] = useState(false);
  const [proposalError, setProposalError] = useState('');
  const [proposalFieldErrors, setProposalFieldErrors] = useState({});
  const proposalFormRef = useRef(null);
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
      if (!proposalLecturerList.length || loadedProposalRound.current !== proposalPolicy.application_round) {
        setProposalLoading(true);
      }
      setProposalBlockedByRanking(false);

      const savedRankings = await applicationApi.getMyRankings();
      if (Array.isArray(savedRankings) && savedRankings.some(ranking => ranking.review_status !== 'Rejected')) {
        setProposalBlockedByRanking(true);
        setProposalError('You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.');
        setProposalLecturerList([]);
        return;
      }

      const profile = await studentProfileApi.getMyProfile();
      setProfileMissingFields(profile.submission_missing_fields || []);
      const resolvedField = resolveProposalField(profile.programme);
      setStudentProposalField(resolvedField);

      if (!proposalLecturerList.length) setSelectedField(resolvedField || majorFields[0]);

      const lecturerData = await applicationApi.getProposalLecturers();
      const convertedLecturers = lecturerData.map(convertProposalLecturer);

      setProposalLecturerList(convertedLecturers);
      loadedProposalRound.current = proposalPolicy.application_round;

      if (!resolvedField) {
        setProposalError('Please fill in and complete My Profile first');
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
    if (mode === 'form' && proposalLecturerList.length && loadedProposalRound.current === proposalPolicy.application_round) return;
    if (proposalPolicy.application_round) loadProposalData();
  }, [currentUser?.id, proposalView, routeParams.lecturerId, proposalPolicy.application_round]);

  useLayoutEffect(() => {
    if (mode !== 'list') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [mode, routeParams.lecturerId, routeParams.proposalId]);

  useEffect(() => {
    setPreviewLecturerId(null);
  }, [mode, routeParams.lecturerId, proposalListView]);

  useLayoutEffect(() => {
    if (mode !== 'list' || proposalListView !== 'lecturers' || proposalLoading || !supervisorListScroll.current) return;
    const { top, left, tableLeft } = supervisorListScroll.current;
    if (supervisorTableRef.current) supervisorTableRef.current.scrollLeft = tableLeft;
    window.scrollTo({ top, left, behavior: 'instant' });
    supervisorListScroll.current = null;
  }, [mode, proposalListView, proposalLoading]);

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
    window.addEventListener('pageDataChanged', refreshDecisions);
    document.addEventListener('visibilitychange', refreshDecisions);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshDecisions);
      window.removeEventListener('pageDataChanged', refreshDecisions);
      document.removeEventListener('visibilitychange', refreshDecisions);
    };
  }, [currentUser?.id, mode]);

  useEffect(() => {
    let active = true;
    setApprovedTitlesLoading(true);
    setApprovedTitlesError('');
    function loadApprovedTitles() {
      applicationApi.getApprovedOwnProposals()
        .then((data) => { if (active) setApprovedProposals(Array.isArray(data) ? data : []); })
        .catch((error) => { if (active) setApprovedTitlesError(error.message || 'Failed to load approved titles.'); })
        .finally(() => { if (active) setApprovedTitlesLoading(false); });
    }
    loadApprovedTitles();
    window.addEventListener('pageDataChanged', loadApprovedTitles);
    return () => { active = false; window.removeEventListener('pageDataChanged', loadApprovedTitles); };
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
    setProposalFieldErrors({});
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
  const lecturerSubmissions = (selectedLecturer?.submissions || []).filter(submission => submission.status !== 'Withdrawn').sort((left, right) => {
    const approvedFirst = Number(right.status === 'Approved') - Number(left.status === 'Approved');
    if (approvedFirst) return approvedFirst;
    const leftDate = Date.parse(left.submittedAt) || 0;
    const rightDate = Date.parse(right.submittedAt) || 0;
    return rightDate - leftDate || Number(right.id) - Number(left.id);
  });
  const studentSubmissions = proposalLecturerList
    .map((lecturer) => lecturer.ownSubmission)
    .filter(Boolean);
  const activeLecturerIds = new Set(studentSubmissions.filter((submission) => !['Rejected', 'Withdrawn'].includes(submission.status)).map((submission) => submission.lecturerId));
  const hasSubmittedToSelectedLecturer = Boolean(selectedLecturer?.ownSubmission);
  const canReviseSelectedProposal = ['Revision Requested', 'Rejected', 'Withdrawn'].includes(selectedLecturer?.ownSubmission?.status);
  const canWithdrawSelectedProposal = ['Submitted', 'Pending', 'Under Review', 'Revision Requested'].includes(selectedLecturer?.ownSubmission?.status);
  const submissionLimitReached = activeLecturerIds.size >= 5;
  const submissionUsesNewSlot = !hasSubmittedToSelectedLecturer || ['Rejected', 'Withdrawn'].includes(selectedLecturer?.ownSubmission?.status);
  const submissionBlockedByLimit = submissionLimitReached && submissionUsesNewSlot;

  function openLecturerDetail(lecturer) {
    if (proposalBlockedByRanking) return;

    setProposalError('');
    supervisorListScroll.current = {
      top: window.scrollY,
      left: window.scrollX,
      tableLeft: supervisorTableRef.current?.scrollLeft || 0,
    };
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
      setProposalError('You have reached the maximum of 5 active proposals. A rejected or withdrawn proposal frees a submission slot.');
      return;
    }

    setProposalError('');
    navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}/submit`);
  }

  function updateProposalField(field, value) {
    setFormData((current) => ({ ...current, [field]: value }));
    if (value.trim()) setProposalFieldErrors((current) => ({ ...current, [field]: '' }));
  }

  async function withdrawProposal() {
    const proposal = selectedLecturer?.ownSubmission;
    if (!proposal || !canWithdrawSelectedProposal || !proposalPolicy.can_submit || proposalWithdrawing || proposalSubmitting) return;
    if (!(await confirmAction('Withdraw this application? You can edit and resubmit your proposal while submissions are open.', {
      confirmLabel: 'Withdraw', tone: 'danger', details: `${proposal.title}\n${selectedLecturer.name}`,
    }))) return;
    try {
      setProposalWithdrawing(true);
      setProposalError('');
      const withdrawn = await applicationApi.withdrawMyOwnProposal(proposal.id);
      setProposalLecturerList(lecturers => lecturers.map(lecturer => lecturer.id === selectedLecturer.id ? {
        ...lecturer, ownSubmission: convertOwnProposalSubmission(withdrawn),
        submissions: lecturer.submissions.filter(submission => String(submission.id) !== String(proposal.id)),
      } : lecturer));
      await refreshPolicies();
    } catch (error) {
      await loadProposalData();
      setProposalError(error.message || 'Failed to withdraw your proposal.');
    } finally {
      setProposalWithdrawing(false);
    }
  }

  async function submitToLecturer() {
    if (!selectedLecturer) return;
    if (!proposalPolicy.can_submit) return;
    if (proposalBlockedByRanking) return;
    if (!isLecturerInStudentProgramme(selectedLecturer)) return;
    if (hasSubmittedToSelectedLecturer && !canReviseSelectedProposal) return;
    if (submissionBlockedByLimit) return;

    const nextFieldErrors = {};
    if (!formData.title.trim()) nextFieldErrors.title = 'Please enter a project title.';
    if (!formData.collaborator.trim()) nextFieldErrors.collaborator = 'Potential collaborator is required.';
    if (!formData.tools.trim()) nextFieldErrors.tools = 'Tools is required.';
    if (!formData.description.trim()) nextFieldErrors.description = 'Please enter a project description.';
    if (!formData.outcome.trim()) nextFieldErrors.outcome = 'Please enter the expected outcome.';
    setProposalFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length) {
      proposalFormRef.current?.querySelector(`[name="${Object.keys(nextFieldErrors)[0]}"]`)?.focus();
      return;
    }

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
        application_round: loadedProposalRound.current,
        lecturer_user_id: selectedLecturer.id,
        title: formData.title.trim(),
        area: formData.area,
        collaborator: formData.collaborator.trim(),
        tools: formData.tools.trim(),
        description: formData.description.trim(),
        outcome: formData.outcome.trim(),
      });

      confirmPathway?.('proposal');
      await loadProposalData();
      navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}`);
    } catch (error) {
      const inputErrors = getApiFieldErrors(error, { title: 'title', collaborator: 'collaborator', tools: 'tools', description: 'description', outcome: 'outcome' });
      if (Object.keys(inputErrors).length) {
        setProposalFieldErrors(inputErrors);
        focusFirstInvalid(proposalFormRef);
      } else setProposalError(error.message || 'Failed to submit proposal.');
    } finally {
      setProposalSubmitting(false);
    }
  }

  function renderLecturerAvatar(lecturer, className) {
    const avatar = <Avatar name={lecturer.name} imageUrl={lecturer.profilePictureUrl} className={className} />;
    if (!lecturer.profilePictureUrl) return avatar;

    return (
      <button
        type="button"
        className="lecturer-profile-picture-button"
        aria-label={`View ${lecturer.name} profile picture`}
        onClick={(event) => {
          event.stopPropagation();
          setPreviewLecturerId(lecturer.id);
        }}
      >
        {avatar}
      </button>
    );
  }

  function renderLecturerPictureViewer() {
    const lecturer = proposalLecturerList.find(item => item.id === previewLecturerId);
    return lecturer?.profilePictureUrl ? (
      <ProfilePictureViewer
        name={lecturer.name}
        imageUrl={lecturer.profilePictureUrl}
        onClose={() => setPreviewLecturerId(null)}
      />
    ) : null;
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
        {renderHero(mode === 'approved-detail' ? 'Approved Title Details' : mode === 'form' ? 'Submit Proposed Title' : 'Application', mode === 'approved-detail' ? 'Approved Titles' : 'Supervisor List', () => navigate(`${proposalBasePath}/${mode === 'approved-detail' ? 'approved-titles' : 'supervisors'}`))}
        <section className="proposal-flow-content">
          <Card><p>{loading ? 'Loading details...' : error || 'This record was not found.'}</p></Card>
        </section>
      </div>
    );
  }

  if (mode === 'approved-detail' && selectedApprovedProposal) {
    return (
      <div className="proposal-page-shell own-proposal-page">
        {renderHero('Approved Title Details', 'Approved Titles Details', () => navigate(`${proposalBasePath}/approved-titles`))}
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
        {renderHero('Application', selectedLecturer.name, () => navigate(`${proposalBasePath}/supervisors`))}

        <section className="proposal-flow-content lecturer-detail-content">
          {proposalError && <div className="form-alert error">{proposalError}</div>}
          <div className="lecturer-detail-layout">
            <div className="lecturer-detail-stack lecturer-detail-sidebar">
            <Card className="lecturer-info-card">
              <div className="lecturer-info-top">
                {renderLecturerAvatar(selectedLecturer, 'lecturer-avatar-large')}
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
                  <h2>Submitted proposals</h2>
                </div>

                <div className="proposal-submission-table-wrap">
                  <table className="proposal-submission-table">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Student Matric Number</th>
                        <th>Submitted on</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lecturerSubmissions.map((submission, index) => {
                        const isOwnSubmission = selectedLecturer.ownSubmission?.id != null
                          && String(submission.id) === String(selectedLecturer.ownSubmission.id);
                        return (
                          <tr key={submission.id} className={isOwnSubmission ? 'proposal-own-submission-row' : undefined}>
                            <td>{index + 1}</td>
                            <td>{(isOwnSubmission ? submission.studentMatricNumber : maskMatricNumber(submission.studentMatricNumber)) || '—'}</td>
                            <td>{submission.submittedOn}</td>
                            <td><StatusPill status={submission.status === 'Submitted' ? 'Pending' : submission.status} /></td>
                          </tr>
                        );
                      })}
                      {lecturerSubmissions.length === 0 && (
                        <tr>
                          <td colSpan="4" className="empty-table-message">No student proposal has been submitted to this lecturer yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
              <div className="lecturer-proposal-footer">
                <div className="lecturer-quota-grid">
                  <div>
                    <span>Received titles</span>
                    <strong>{totalReceived}</strong>
                  </div>
                  <div>
                    <span>Approval limit</span>
                    <span className="lecturer-approval-usage">{totalApproved}/<strong>{selectedLecturer.proposalQuota}</strong></span>
                  </div>
                </div>
                <div className="lecturer-proposal-submit-actions">
                  <div className="lecturer-proposal-submit-buttons">
                    {(!hasSubmittedToSelectedLecturer || canReviseSelectedProposal) && (
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={openProposalForm}
                        disabled={proposalWithdrawing || proposalSubmitting || !proposalPolicy.can_submit || !selectedLecturerAllowed || submissionBlockedByLimit}
                      >
                        {canReviseSelectedProposal ? '+ Resubmit' : '+ Submit'}
                      </button>
                    )}
                    {canWithdrawSelectedProposal && (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={!proposalPolicy.can_submit || proposalWithdrawing || proposalSubmitting || proposalLoading}
                        onClick={withdrawProposal}
                      >
                        {proposalWithdrawing ? 'Withdrawing…' : 'Withdraw'}
                      </button>
                    )}
                  </div>
                  {!selectedLecturerAllowed && (
                    <small className="proposal-limit-text">Only can submit your own FYP titles to supervisors from your own department.</small>
                  )}
                  {submissionBlockedByLimit && (
                    <small className="proposal-limit-text">You have reached the maximum of 5 active proposals.</small>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
        {renderLecturerPictureViewer()}
      </div>
    );
  }

  if (mode === 'form' && selectedLecturer) {
    const canSubmit = proposalPolicy.can_submit && profileMissingFields?.length === 0 && !proposalBlockedByRanking && isLecturerInStudentProgramme(selectedLecturer) && (!hasSubmittedToSelectedLecturer || canReviseSelectedProposal) && !submissionBlockedByLimit && !proposalLoading && !proposalSubmitting;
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
          <div className="proposal-form-layout" ref={proposalFormRef}>
            <Card className="proposal-form-card refined-proposal-form-card">
            <div className="form-card-header">
              <Badge tone="blue">{activeLecturerIds.size}/5 active submissions</Badge>
            </div>

            <div className="form-grid">
              <Field label="Project title" required error={proposalFieldErrors.title}>
                <input
                  name="title"
                  required
                  value={formData.title}
                  onChange={(event) => updateProposalField('title', event.target.value)}
                  placeholder="Enter your proposed FYP title"
                />
              </Field>
              <Field label="Potential collaborator" required error={proposalFieldErrors.collaborator}>
                <input
                  name="collaborator"
                  required
                  value={formData.collaborator}
                  onChange={(event) => updateProposalField('collaborator', event.target.value)}
                  placeholder="Enter potential collaborator name"
                />
              </Field>
            </div>

            <Field label="Tools" required error={proposalFieldErrors.tools}>
                <input
                  name="tools"
                  required
                  value={formData.tools}
                  onChange={(event) => updateProposalField('tools', event.target.value)}
                  placeholder="Example: React.js, Python, MySQL"
                />
              </Field>

            <Field label="Project description" required error={proposalFieldErrors.description}>
              <textarea
                name="description"
                required
                rows="6"
                value={formData.description}
                onChange={(event) => updateProposalField('description', event.target.value)}
                placeholder="Describe the problem, proposed solution, target users, main features, and project scope."
              />
            </Field>

            <Field label="Expected outcome" required error={proposalFieldErrors.outcome}>
              <textarea
                name="outcome"
                required
                rows="5"
                value={formData.outcome}
                onChange={(event) => updateProposalField('outcome', event.target.value)}
                placeholder="Describe expected deliverables, prototype output, or evaluation result."
              />
            </Field>

            <div className="proposal-form-actions">
              <button type="button" className="ghost-btn" onClick={() => navigate(`${proposalBasePath}/supervisors/${encodeURIComponent(selectedLecturer.id)}`)}>Cancel</button>
              <button type="button" className="primary-btn" disabled={!canSubmit} onClick={submitToLecturer}>
                {proposalSubmitting ? 'Submitting...' : 'Submit'}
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
      {renderHero('Propose Own FYP Title', 'Propose Own FYP Title', () => setCurrentPage('applicationPath'))}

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
          <div className="proposal-lecturer-table-wrap" ref={supervisorTableRef}>
            <table className="proposal-lecturer-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Lecturer</th>
                  <th>Approval limit</th>
                  <th>Received titles</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {proposalLoading && (
                  <tr>
                    <td colSpan="5" className="empty-table-message">Loading lecturers...</td>
                  </tr>
                )}
                {!proposalLoading && filteredLecturers.map((lecturer, index) => (
                    <tr key={lecturer.id} onClick={() => openLecturerDetail(lecturer)}>
                      <td>{index + 1}</td>
                      <td>
                        <div className="lecturer-table-name">
                          {renderLecturerAvatar(lecturer, 'lecturer-avatar-small')}
                          <div>
                            <strong>{lecturer.name}</strong>
                            <small>{lecturer.email}</small>
                          </div>
                        </div>
                      </td>
                      <td>{lecturer.proposalQuota}</td>
                      <td>{lecturer.submissions.length}</td>
                      <td>
                        <button type="button" className="table-icon-btn" onClick={(event) => { event.stopPropagation(); openLecturerDetail(lecturer); }}>
                          View
                        </button>
                      </td>
                    </tr>
                ))}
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
                        <td>{approvedStartIndex + index + 1}</td><td>{proposal.title}</td><td>{proposal.lecturer_name}</td><td>{proposal.allocated_count ?? 0} of {proposal.quota ?? 1}</td>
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
      {renderLecturerPictureViewer()}
    </div>
  );
}
export function ApplicationStatus({ currentUser, setCurrentPage }) {
  return <ApplicationRoundStatus setCurrentPage={setCurrentPage} studentId={currentUser?.id} />;
}

export function OwnProposalStatusDetail({ currentUser, routeParams, setCurrentPage }) {
  const proposalId = routeParams?.proposalId;
  const { state: navigationState } = useLocation();
  const [proposal, setProposal] = useState(() => {
    const snapshot = navigationState?.ownProposal;
    return currentUser?.id != null && navigationState?.studentId === currentUser.id
      && snapshot && String(snapshot.id) === String(proposalId)
      ? convertOwnProposalSubmission(snapshot) : null;
  });
  const [error, setError] = useState('');
  const listItems = (value) => String(value || 'Not specified')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  useEffect(() => {
    let isActive = true;

    applicationApi.getApplicationState()
      .then((state) => {
        if (!isActive) return;
        const match = getOwnProposals(state).find(
          (item) => String(item.id) === String(proposalId)
        );

        setProposal(match ? convertOwnProposalSubmission(match) : null);
        if (!match) setError('Proposal details were not found.');
      })
      .catch((loadError) => {
        if (!isActive) return;
        setProposal(null);
        setError(loadError.message || 'Failed to load proposal details.');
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

      <section className="portal-hero-content own-proposal-status-detail-content" aria-busy={!proposal && !error}>
        {error && <div className="form-alert error" role="alert">{error}</div>}
        {proposal && (
          <Card className="project-details-card own-proposal-student-input-card">
            <div className="project-detail-title-row">
              <h2>{proposal.title}</h2>
              <Badge tone="blue">Pathway 2</Badge>
              <StatusPill status={proposal.status === 'Submitted' ? 'Pending' : proposal.status} />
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

const ACADEMIC_PROJECT_PHASES = [1, 2];
const ACADEMIC_PROJECT_SESSIONS = {
  monitoring: {
    label: 'Monitoring Session',
    icon: '👥',
    placeholder: 'Paste Google Drive link',
    resultTitle: 'Monitoring Result',
  },
  viva: {
    label: 'Viva Session',
    icon: '🛡',
    placeholder: 'Paste viva slide link',
    resultTitle: 'Viva Result',
  },
  final_report: {
    label: 'Final Report Submission',
    icon: '📄',
    placeholder: 'Paste final report link',
  },
};

export function AcademicProjectPage() {
  const { getPolicy, refresh } = useActivityPolicies();
  const [activePhase, setActivePhase] = useState(1);
  const [expandedPhase, setExpandedPhase] = useState(1);
  const [activeSession, setActiveSession] = useState('monitoring');
  const [activePanel, setActivePanel] = useState('Panel 1');
  const [phaseLoads, setPhaseLoads] = useState({});
  const loadError = phaseLoads[activePhase]?.error;
  const hasConfirmedProject = Object.values(phaseLoads).some(result => result.hasProject);

  function selectSession(session) {
    setActiveSession(session);
    setActivePanel('Panel 1');
  }

  return (
    <div className="academic-project-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Submission</h1>
          <span><Breadcrumb>Academic Project {activePhase} • {ACADEMIC_PROJECT_SESSIONS[activeSession].label}</Breadcrumb></span>
        </div>
      </section>

      <section className={`academic-project-content${loadError && !hasConfirmedProject ? ' academic-project-content-unavailable' : ''}`}>
        {loadError && <div className="form-alert error academic-project-load-error" role="alert">{loadError}</div>}
        {hasConfirmedProject && <Card className="academic-side-menu">
          <nav className="academic-project-navigation" aria-label="Academic Project submissions">
            {ACADEMIC_PROJECT_PHASES.map((phase) => (
              <div className="academic-project-group" key={phase}>
                <button
                  className="academic-side-item academic-project-toggle"
                  type="button"
                  aria-expanded={expandedPhase === phase}
                  aria-controls={`academic-project-sessions-${phase}`}
                  onClick={() => {
                    setExpandedPhase(expandedPhase === phase ? null : phase);
                    if (activePhase !== phase) {
                      setActivePhase(phase);
                      selectSession('monitoring');
                    }
                  }}
                >
                  Academic Project {phase}
                  <span className="academic-project-chevron" aria-hidden="true" />
                </button>
                <div id={`academic-project-sessions-${phase}`} className="academic-project-sessions" hidden={expandedPhase !== phase}>
                  {Object.entries(ACADEMIC_PROJECT_SESSIONS).map(([key, session]) => {
                    const selected = activePhase === phase && activeSession === key;
                    return (
                      <button
                        key={key}
                        className={`academic-side-item${selected ? ' active' : ''}`}
                        type="button"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => selectSession(key)}
                      >
                        <span aria-hidden="true">{session.icon}</span>
                        {session.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </Card>}

        {ACADEMIC_PROJECT_PHASES.map((phase) => (
          <AcademicProjectSubmissionForm
            key={phase}
            phase={phase}
            isActive={activePhase === phase}
            activeSession={activeSession}
            activePanel={activePanel}
            setActivePanel={setActivePanel}
            submissionPolicy={getPolicy(activeSession, phase)}
            refreshPolicies={refresh}
            setPhaseLoads={setPhaseLoads}
          />
        ))}
      </section>
    </div>
  );
}

function AcademicProjectSubmissionForm({ phase, isActive, activeSession, activePanel, setActivePanel, submissionPolicy, refreshPolicies, setPhaseLoads }) {
  const [data, setData] = useState(null);
  const [links, setLinks] = useState({ monitoring: '', viva: '', final_report: '' });
  const [linkErrors, setLinkErrors] = useState({});
  const [editingSessions, setEditingSessions] = useState({});
  const submissionLinkRef = useRef(null);
  const [savingType, setSavingType] = useState('');
  const [notice, setNotice] = useState(null);

  const current = ACADEMIC_PROJECT_SESSIONS[activeSession];
  const project = data?.project;
  const submission = data?.submissions?.[activeSession];
  const savedLinkLocked = Boolean(submission) && !editingSessions[activeSession];
  const inputId = `academic-submission-${phase}-${activeSession}`;
  const error = notice?.session === activeSession && notice.error;
  const message = notice?.session === activeSession && notice.message;
  const currentResult = activeSession === 'final_report'
    ? null
    : data?.results?.[activeSession]?.[activePanel === 'Panel 1' ? 'panel_1' : 'panel_2'];

  useEffect(() => {
    let cancelled = false;
    async function loadSubmissions() {
      try {
        const loaded = await academicProjectApi.getStudentSubmissions(phase);
        if (cancelled) return;
        if (!loaded?.project) {
          setPhaseLoads((previous) => ({ ...previous, [phase]: { error: 'No project has been confirmed yet.' } }));
          return;
        }
        setData(loaded);
        setPhaseLoads((previous) => ({ ...previous, [phase]: { hasProject: true } }));
        setLinks(Object.fromEntries(Object.keys(ACADEMIC_PROJECT_SESSIONS).map((session) => (
          [session, loaded?.submissions?.[session]?.link_url || '']
        ))));
      } catch (error) {
        if (!cancelled) {
          setPhaseLoads((previous) => ({ ...previous, [phase]: { error: error.message || 'Failed to load Academic Project submissions.' } }));
        }
      }
    }
    loadSubmissions();
    return () => { cancelled = true; };
  }, [phase, setPhaseLoads]);

  function editSubmission() {
    setEditingSessions((previous) => ({ ...previous, [activeSession]: true }));
    submissionLinkRef.current?.focus();
  }

  async function saveSubmission() {
    if (!submissionPolicy.can_submit) {
      setNotice({ session: activeSession, error: submissionPolicy.reason });
      return;
    }
    const linkUrl = links[activeSession].trim();
    const linkError = !linkUrl ? 'Please paste a submission link.'
      : !submissionLinkRef.current?.validity.valid || !/^https?:\/\//i.test(linkUrl) ? 'Please enter a valid link, starting with https:// or http://.'
        : linkUrl.length > 2048 ? 'Use no more than 2048 characters.' : '';
    setLinkErrors((currentErrors) => ({ ...currentErrors, [activeSession]: linkError }));
    setNotice(null);
    if (linkError) {
      submissionLinkRef.current?.focus();
      return;
    }
    try {
      setSavingType(activeSession);
      const saved = await academicProjectApi.saveStudentSubmission(activeSession, linkUrl, phase);
      setData(saved);
      setLinks((previous) => ({ ...previous, [activeSession]: saved.submissions[activeSession].link_url }));
      setEditingSessions((previous) => ({ ...previous, [activeSession]: false }));
      setNotice({ session: activeSession, message: submission ? 'Link updated successfully.' : 'Link saved successfully.' });
    } catch (saveError) {
      const inputErrors = getApiFieldErrors(saveError, { link_url: activeSession });
      if (inputErrors[activeSession]) {
        setLinkErrors((currentErrors) => ({ ...currentErrors, ...inputErrors }));
        if (submissionLinkRef.current?.id === inputId) submissionLinkRef.current.focus();
      } else setNotice({ session: activeSession, error: saveError.message || 'Failed to save submission.' });
      await refreshPolicies();
    } finally {
      setSavingType('');
    }
  }

  if (!isActive || !project) return null;

  return (
    <>
      <div className="academic-main-stack">
        <Card className="academic-form-card">
          <div className="card-title-row">
            <div className="academic-form-heading">
              <h2>{current.label}</h2>
              <div className="academic-form-status">
                <span role="status" aria-live="polite" aria-label="Submission status">
                  <Badge tone={submissionPolicy.status === 'Open' ? 'green' : submissionPolicy.status === 'Closed' ? 'red' : 'amber'}>{submissionPolicy.status}</Badge>
                </span>
                <ActivityDeadlineNotice policy={submissionPolicy} showStatus={false} />
              </div>
            </div>
            <button
              type="button"
              className="primary-btn small"
              onClick={savedLinkLocked ? editSubmission : saveSubmission}
              disabled={Boolean(savingType) || !submissionPolicy.can_submit}
            >
              {savingType === activeSession
                ? 'Saving...'
                : savedLinkLocked
                  ? 'Edit'
                  : 'Save'}
            </button>
          </div>

          <div className="drive-input-row">
            <label htmlFor={inputId}>Google Drive Link</label>
            <div className={`drive-input-box${linkErrors[activeSession] ? ' field-invalid' : ''}`}>
              <span className="drive-google-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false">
                  <path d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.55h3.24c1.9-1.75 2.98-4.33 2.98-7.42Z" />
                  <path d="M12 22c2.7 0 4.98-.9 6.64-2.35l-3.24-2.55c-.9.6-2.05.96-3.4.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.63A10 10 0 0 0 12 22Z" />
                  <path d="M6.39 13.93A6.02 6.02 0 0 1 6.08 12c0-.67.12-1.32.31-1.93V7.44H3.04A10 10 0 0 0 2 12c0 1.61.39 3.14 1.04 4.56l3.35-2.63Z" />
                  <path d="M12 5.94c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.44l3.35 2.63C7.18 7.7 9.39 5.94 12 5.94Z" />
                </svg>
              </span>
              <input
                ref={submissionLinkRef}
                id={inputId}
                type="url"
                value={links[activeSession]}
                placeholder={current.placeholder}
                disabled={!submissionPolicy.can_submit}
                readOnly={savedLinkLocked || savingType === activeSession}
                aria-invalid={linkErrors[activeSession] ? 'true' : undefined}
                aria-describedby={linkErrors[activeSession] ? `${inputId}-error` : undefined}
                onInvalid={(event) => event.preventDefault()}
                onChange={(event) => {
                  setLinks((previous) => ({ ...previous, [activeSession]: event.target.value }));
                  if (/^https?:\/\//i.test(event.target.value.trim()) && event.target.validity.valid && event.target.value.trim().length <= 2048) {
                    setLinkErrors((currentErrors) => ({ ...currentErrors, [activeSession]: '' }));
                  }
                  setNotice(null);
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
            {linkErrors[activeSession] && <small id={`${inputId}-error`} className="field-error">{linkErrors[activeSession]}</small>}
            {submission?.updated_at && (
              <small className="academic-submission-meta">
                Last updated {formatMalaysiaTime(submission.updated_at, { includeTimezone: false })}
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
      {message && createPortal(
        <div className="ranking-choice-modal-backdrop system-message-backdrop" role="presentation" onMouseDown={() => setNotice(null)}>
          <div
            className="ranking-choice-modal ranking-feedback-modal academic-submission-success-modal system-message-popup"
            role="dialog"
            aria-modal="true"
            aria-labelledby="academic-submission-success-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p id="academic-submission-success-title" className="system-message-text">{message}</p>
            <div className="ranking-feedback-actions applicant-decision-footer">
              <button type="button" className="applicant-decision-confirm" onClick={() => setNotice(null)}>OK</button>
            </div>
          </div>
        </div>, document.body
      )}
    </>
  );
}


export function TemplatePage() {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewingId, setViewingId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let latestRequest = 0;
    async function loadTemplates(initial = false) {
      const requestId = ++latestRequest;
      try {
        if (initial) setLoading(true);
        const data = await templateFileApi.list();
        if (cancelled || requestId !== latestRequest) return;
        setTemplates(Array.isArray(data) ? data : []);
        setError('');
      } catch (loadError) {
        if (!cancelled && requestId === latestRequest) setError(loadError.message || 'Failed to load template files.');
      } finally {
        if (!cancelled && requestId === latestRequest) setLoading(false);
      }
    }

    const refresh = () => loadTemplates();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    loadTemplates(true);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageDataChanged', refresh);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageDataChanged', refresh);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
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
          <h1>Template</h1>
          <span><Breadcrumb>Template • Uploaded Files</Breadcrumb></span>
        </div>
      </section>

      <section className="template-content">
        <Card className="template-list-card">
          {error && <div className="form-alert error">{error}</div>}
          <div className="template-table-wrap">
            <table className={`template-table${templates.length === 0 ? ' template-table-empty' : ''}`}>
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
                        <span className="template-file-title">{template.title}</span>
                        <button
                          type="button"
                          className="template-link table-subtext"
                          disabled={viewingId === template.id}
                          onClick={() => viewTemplate(template)}
                        >
                          {viewingId === template.id ? 'Opening...' : template.original_filename}
                        </button>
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
                    <td colSpan="4" className="empty-table-message">No file.</td>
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
