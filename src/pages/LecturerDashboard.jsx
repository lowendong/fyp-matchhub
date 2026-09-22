import { useEffect, useState } from 'react';
import { Breadcrumb } from '../components/UI.jsx';
import { academicProjectApi, applicationApi, fypTitleApi } from '../services/api.js';
import './LecturerDashboard.css';

const titleStatuses = {
  approved: ['Approved', 'green'],
  pending: ['Pending review', 'amber'],
  draft: ['Draft', 'gray'],
  rejected: ['Rejected', 'red'],
  revision_requested: ['Revision requested', 'amber'],
};
const pendingProposalStatuses = new Set(['submitted', 'pending', 'under review']);
const emptyState = () => ({ titles: null, proposals: null, submissions: null, errors: [], pending: ['titles', 'proposals', 'submissions'] });

function Icon({ name, ...props }) {
  const paths = {
    projects: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z" /><path d="M3 10h18" /></>,
    proposal: <><path d="M7 3h10l3 3v15H4V3h3Z" /><path d="M8 9h8M8 13h8M8 17h5" /></>,
    evaluation: <><path d="M9 5H5v16h14V5h-4M9 3h6v4H9Z" /><path d="m8 14 3 3 5-6" /></>,
    arrow: <path d="m9 5 7 7-7 7" />,
    refresh: <><path d="M20 11a8 8 0 1 0-2 7M20 4v7h-7" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
    collaboration: <><circle cx="9" cy="7" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v2" /></>,
    template: <><path d="M4 3h16v18H4ZM4 9h16M10 9v12" /></>,
    messages: <path d="M21 4H3v13h5l4 4 4-4h5Z" />,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}

function dateValue(value) {
  return Date.parse(value || '') || 0;
}

function requireArray(value) {
  if (!Array.isArray(value)) throw new Error('Unexpected response');
  return value;
}

function DashboardContent({ setCurrentPage }) {
  const [data, setData] = useState(emptyState);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData(emptyState());
    const requests = [
      ['titles', 'FYP titles', () => fypTitleApi.getMyLecturerTitles().then(requireArray)],
      ['proposals', 'Student proposals', () => applicationApi.getLecturerOwnProposals().then(requireArray)],
      ['submissions', 'Student submissions', () => academicProjectApi.getLecturerSubmissions().then((value) => requireArray(value?.submissions))],
    ];
    // Proposal screening can take longer; show the other records as they arrive.
    Promise.allSettled(requests.map(async ([key, label, request]) => {
      try {
        const rows = await request();
        if (!cancelled) setData((current) => ({ ...current, [key]: rows, pending: current.pending.filter((item) => item !== key) }));
      } catch {
        if (!cancelled) setData((current) => ({ ...current, errors: [...current.errors, label], pending: current.pending.filter((item) => item !== key) }));
      }
    })).then(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refresh]);

  const titles = data.titles || [];
  const titlesLoading = data.pending.includes('titles');
  const reviewsLoading = data.pending.some((key) => key === 'proposals' || key === 'submissions');
  const proposals = data.proposals?.filter((row) => pendingProposalStatuses.has(String(row.status).toLowerCase())) || [];
  const evaluations = data.submissions?.filter((row) => row.can_evaluate === true && ['monitoring', 'viva'].includes(row.submission_type) && row.evaluation?.status !== 'published') || [];
  const recentTitles = [...titles].sort((a, b) => dateValue(b.updated_at || b.created_at) - dateValue(a.updated_at || a.created_at) || b.id - a.id).slice(0, 5);
  const revisions = titles.filter((title) => title.status === 'revision_requested').length;
  const queue = [
    ...proposals.map((row) => ({ key: `proposal-${row.id}`, title: row.title, student: row.student_name, type: 'Own-title proposal', date: row.submitted_at, icon: 'proposal', page: 'lecturerApplicants' })),
    ...evaluations.map((row) => ({ key: `evaluation-${row.id}`, title: row.project_title, student: row.student_name, type: row.submission_type === 'viva' ? 'Viva evaluation' : 'Monitoring evaluation', date: row.updated_at, icon: 'evaluation', page: 'lecturerEvaluation', params: { submissionId: row.id } })),
  ].sort((a, b) => dateValue(a.date) - dateValue(b.date));

  const metrics = [
    { key: 'titles', label: 'FYP titles', value: titles.length, description: `${titles.filter((row) => row.status === 'approved').length} approved · ${titles.filter((row) => row.status === 'pending').length} awaiting coordinator`, icon: 'projects', page: 'lecturerProjects', tone: 'blue' },
    { key: 'proposals', label: 'Proposals to review', value: proposals.length, description: 'Student-proposed titles awaiting your decision', icon: 'proposal', page: 'lecturerApplicants', tone: 'amber' },
    { key: 'submissions', label: 'Evaluations to complete', value: evaluations.length, description: 'Assigned monitoring and viva submissions', icon: 'evaluation', page: 'lecturerAcademicProject', tone: 'purple' },
  ];

  return (
    <div className="lecturer-overview lecturer-dashboard-page">
      <header className="ld-header lecturer-dashboard-hero-row">
        <div>
          <h1>Lecturer dashboard</h1>
          <p><Breadcrumb>Dashboard • Lecturer dashboard</Breadcrumb></p>
        </div>
        <button type="button" className="ld-primary" onClick={() => setCurrentPage('lecturerProjects')}><Icon name="projects" />Manage projects</button>
      </header>

      <div className="ld-summary">
      <div className="ld-overview-heading">
        <h2>At a glance</h2>
        <button type="button" className="ld-refresh" disabled={loading} onClick={() => setRefresh((value) => value + 1)}><Icon name="refresh" />{loading ? 'Loading…' : 'Refresh'}</button>
      </div>
      {data.errors.length > 0 && <div className="ld-error" role="alert">Unable to load: {data.errors.join(', ')}. Refresh to try again. Available records are still shown below.</div>}

      <section className="ld-metrics" aria-label="Lecturer summary" aria-busy={loading}>
        {metrics.map((metric) => <button type="button" className="ld-metric" key={metric.key} onClick={() => setCurrentPage(metric.page)}>
          <span className="ld-metric-top"><span>{metric.label}</span><span className={`ld-icon ld-icon-${metric.tone}`}><Icon name={metric.icon} /></span></span>
          <strong>{data[metric.key] === null ? '—' : metric.value}</strong>
          <span className="ld-metric-bottom"><span>{data.pending.includes(metric.key) ? 'Loading records…' : data[metric.key] === null ? 'Unavailable · refresh to try again' : metric.description}</span><Icon name="arrow" /></span>
        </button>)}
      </section>
      </div>

      <div className="ld-columns">
        <section className="ld-panel" aria-labelledby="ld-titles-heading" aria-busy={titlesLoading}>
          <div className="ld-panel-heading">
            <div><h2 id="ld-titles-heading">My FYP titles</h2><p>Your most recently updated projects.</p></div>
            <button type="button" className="ld-text-link" onClick={() => setCurrentPage('lecturerProjects')}>View all<Icon name="arrow" /></button>
          </div>
          {revisions > 0 && <button type="button" className="ld-revision-note" onClick={() => setCurrentPage('lecturerProjects')}>{revisions} {revisions === 1 ? 'title needs' : 'titles need'} revision<Icon name="arrow" /></button>}
          {titlesLoading ? <div className="ld-empty" role="status">Loading your project titles…</div> : data.titles === null ? <div className="ld-empty">Project titles could not be loaded.</div> : recentTitles.length === 0 ? (
            <div className="ld-empty"><span className="ld-empty-icon"><Icon name="projects" /></span><h3>No FYP titles yet</h3><p>Create a title in FYP Project to get started.</p><button type="button" className="ld-text-link" onClick={() => setCurrentPage('lecturerProjects')}>Open FYP Project<Icon name="arrow" /></button></div>
          ) : <div className="ld-title-list">
            <div className="ld-list-labels"><span>Project title</span><span>Status</span></div>
            {recentTitles.map((title) => {
              const [label, tone] = titleStatuses[title.status] || [title.status || 'Unknown', 'gray'];
              return <button type="button" className="ld-title-row" key={title.id} onClick={() => setCurrentPage('lecturerProjects')}>
                <span className="ld-title-copy"><strong>{title.title}</strong><span>{title.status === 'approved' ? `${title.allocated_count ?? 0} of ${title.quota ?? 1} ${Number(title.quota ?? 1) === 1 ? 'place' : 'places'} filled` : title.status === 'pending' ? 'Awaiting coordinator approval' : title.status === 'draft' ? 'Not submitted for review' : title.status === 'revision_requested' ? 'Review the coordinator’s feedback' : 'Check project details for feedback'}</span></span>
                <span className={`ld-status ld-status-${tone}`}><span />{label}</span>
              </button>;
            })}
          </div>}
          <div className="ld-panel-footer">Manage title details, approval status and ranked applicants in FYP Project.</div>
        </section>

        <section className="ld-panel ld-review-panel" aria-labelledby="ld-review-heading" aria-busy={reviewsLoading}>
          <div className="ld-panel-heading"><div><h2 id="ld-review-heading">Needs your review</h2><p>Student proposals and assigned evaluations.</p></div>{!reviewsLoading && <span className="ld-count">{data.proposals === null || data.submissions === null ? 'Partial' : queue.length}</span>}</div>
          {queue.length > 0 ? (
            <div className="ld-review-list">{queue.slice(0, 4).map((item) => <button type="button" className="ld-review-row" key={item.key} onClick={() => setCurrentPage(item.page, item.params)}>
              <span className="ld-review-copy"><span className="ld-review-type">{item.type}</span><strong>{item.title}</strong><span>{item.student || 'Student'}</span></span><Icon name="arrow" />
            </button>)}</div>
          ) : reviewsLoading ? <div className="ld-empty" role="status">Loading your review tasks…</div> : data.proposals === null || data.submissions === null ? <div className="ld-empty">Some review tasks could not be loaded. Refresh to check your queue.</div> : <div className="ld-empty"><span className="ld-empty-icon ld-complete"><Icon name="check" /></span><h3>You’re up to date</h3><p>No proposals or evaluations are waiting for your review.</p></div>}
          <div className="ld-review-footer">
            <button type="button" className="ld-text-link" onClick={() => setCurrentPage('lecturerApplicants')}>Student titles<Icon name="arrow" /></button>
            <button type="button" className="ld-text-link" onClick={() => setCurrentPage('lecturerAcademicProject')}>Submissions<Icon name="arrow" /></button>
          </div>
        </section>
      </div>

      <section className="ld-shortcuts" aria-label="Workspace shortcuts">
        <h2>Workspace shortcuts</h2>
        <div>{[
          ['collaboration', 'Collaboration', 'View project collaborations', 'collaboratorProposals'],
          ['template', 'Templates', 'Find FYP forms and documents', 'template'],
          ['messages', 'Messages', 'Keep in touch with students', 'messages'],
        ].map(([icon, label, description, page]) => <button type="button" key={page} onClick={() => setCurrentPage(page)}><Icon name={icon} /><span><strong>{label}</strong><span>{description}</span></span><Icon name="arrow" /></button>)}</div>
      </section>
    </div>
  );
}

export default function LecturerDashboard(props) {
  return <DashboardContent key={props.currentUser?.id ?? 'lecturer'} {...props} />;
}
