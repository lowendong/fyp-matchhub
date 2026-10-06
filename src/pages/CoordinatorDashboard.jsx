import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Breadcrumb, Card } from '../components/UI.jsx';
import { deadlineApi, panelApi, templateFileApi, topicReviewApi } from '../services/api.js';
import { livePolicyState } from '../services/deadlinePolicy.js';
import { coordinatorTitlePath } from './CoordinatorTitleDetails.jsx';
import './CoordinatorDashboard.css';

const emptyDashboard = () => Object.fromEntries(['review', 'deadlines', 'files', 'panels'].map(key => [key, { data: null, loading: true, error: false }]));

function requireArray(value) {
  if (!Array.isArray(value)) throw new Error('Unexpected response');
  return value;
}

function timestamp(value) {
  if (!value) return 0;
  const normalized = value.length === 10 ? `${value}T00:00:00+08:00`
    : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
  return Date.parse(normalized) || 0;
}

function formatDate(value, withTime = false) {
  const time = timestamp(value);
  if (!time) return 'Not recorded';
  return new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  }).format(time);
}

function Icon({ name, className = '' }) {
  const paths = {
    approved: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
    arrow: <path d="m9 5 7 7-7 7" />,
  };
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function ResourceMessage({ resource, label, onRetry }) {
  return resource.loading ? <div className="coordinator-dashboard-message" role="status">Loading {label.toLowerCase()}…</div>
    : <div className="coordinator-dashboard-message" role="alert"><p>{label} could not be loaded.</p><button type="button" className="coordinator-dashboard-link" onClick={onRetry}>Retry<Icon name="arrow" /></button></div>;
}

export default function CoordinatorDashboard({ setCurrentPage, currentUser }) {
  const welcomeName = (currentUser?.full_name || currentUser?.name
    || [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(' ')
    || 'Coordinator').trim();
  const [data, setData] = useState(emptyDashboard);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const reload = () => setRetry(value => value + 1);

  useEffect(() => {
    let cancelled = false;
    setData(emptyDashboard());
    const requests = [
      ['review', async () => {
        const review = await topicReviewApi.getReview();
        return { topics: requireArray(review?.topics), approved: requireArray(review?.approved_topics) };
      }],
      ['deadlines', async () => requireArray(await deadlineApi.listForCoordinator())],
      ['files', async () => requireArray(await templateFileApi.list())],
      ['panels', async () => requireArray((await panelApi.getCoordinatorAssignments())?.assignments)],
    ];
    Promise.allSettled(requests.map(async ([key, request]) => {
      try {
        const result = await request();
        if (!cancelled) setData(current => ({ ...current, [key]: { data: result, loading: false, error: false } }));
      } catch {
        if (!cancelled) setData(current => ({ ...current, [key]: { data: null, loading: false, error: true } }));
      }
    }));
    return () => { cancelled = true; };
  }, [retry]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const pendingTitles = [...(data.review.data?.topics || [])].sort((a, b) =>
    (timestamp(a.submitted_at) || Infinity) - (timestamp(b.submitted_at) || Infinity) || a.id - b.id);
  const panels = data.panels.data || [];
  const upcomingDeadlines = (data.deadlines.data || []).map(event => {
    const cutoff = timestamp(event.closes_at || (event.deadline_date ? `${event.deadline_date}T23:59:59+08:00` : null));
    const state = livePolicyState({ ...event,
      opens_at: event.opens_at ? new Date(timestamp(event.opens_at)).toISOString() : null,
      closes_at: event.closes_at ? new Date(timestamp(event.closes_at)).toISOString() : null,
    }, now);
    return { ...event, cutoff, state };
  }).filter(event => event.cutoff > now).sort((a, b) => a.cutoff - b.cutoff || a.id - b.id);
  const metrics = [
    { key: 'review', label: 'Pending title review', value: pendingTitles.length, page: 'titleReview' },
    { key: 'review', label: 'Approved titles', value: data.review.data?.approved.length, page: 'titleReview' },
    { key: 'files', label: 'Files uploaded', value: data.files.data?.length, page: 'coordinatorFiles' },
    { key: 'panels', label: 'Panels assigned', value: panels.filter(row => row.panel_one_user_id && row.panel_two_user_id).length, page: 'panelAssignment' },
  ];

  return (
    <div className="project-browser-page coordinator-module-page coordinator-dashboard-page">
      <section className="project-browser-hero compact-project-hero coordinator-module-hero">
        <div className="project-browser-hero-inner coordinator-hero-inner"><div><h1>Welcome {welcomeName}!</h1><span><Breadcrumb>Dashboard • Latest Updated</Breadcrumb></span></div></div>
      </section>
      <section className="project-browser-content coordinator-module-content">
        <section className="coordinator-dashboard-metrics" aria-label="Coordinator summary">
          {metrics.map(metric => <button type="button" className="coordinator-dashboard-metric" key={metric.label}
            aria-label={data[metric.key].data === null ? `${data[metric.key].loading ? 'Loading' : 'Unavailable'}: ${metric.label}` : undefined}
            aria-busy={data[metric.key].loading} onClick={() => setCurrentPage(metric.page)}>
            <span className="coordinator-metric-heading"><strong>{data[metric.key].data === null ? '—' : metric.value}</strong><span>{metric.label}</span></span>
            <Icon name="arrow" className="coordinator-metric-arrow" />
          </button>)}
        </section>
        {data.files.error && <div className="coordinator-dashboard-error" role="alert">Uploaded file count could not be loaded.<button type="button" className="coordinator-dashboard-link" onClick={reload}>Retry<Icon name="arrow" /></button></div>}
        {data.panels.error && <div className="coordinator-dashboard-error" role="alert">Panel assignment count could not be loaded.<button type="button" className="coordinator-dashboard-link" onClick={reload}>Retry<Icon name="arrow" /></button></div>}
        <div className="coordinator-dashboard-columns">
          <Card className="coordinator-dashboard-panel" aria-labelledby="coordinator-review-heading">
            <div className="coordinator-dashboard-panel-heading"><h2 id="coordinator-review-heading">Titles awaiting review</h2>{data.review.data && <span className="coordinator-dashboard-count">{pendingTitles.length}</span>}</div>
            {data.review.data === null ? <ResourceMessage resource={data.review} label="Submitted titles" onRetry={reload} /> : pendingTitles.length === 0 ? (
              <div className="coordinator-dashboard-empty"><span className="coordinator-dashboard-empty-icon"><Icon name="approved" /></span><h3>No titles awaiting review</h3><p>All submitted titles have been reviewed.</p></div>
            ) : <div className="coordinator-dashboard-review-list">
              <div className="coordinator-dashboard-review-labels" aria-hidden="true"><span>Project title</span><span>Submitted</span></div>
              <ul>{pendingTitles.slice(0, 5).map(title => <li key={title.key || title.id}>
                <Link to={coordinatorTitlePath(title.id)} className="coordinator-dashboard-review-row">
                  <span className="coordinator-dashboard-row-copy"><strong>{title.title}</strong><span>{title.lecturer_name || 'Lecturer'}{title.department ? ` • ${title.department}` : ''}</span></span>
                  <time dateTime={title.submitted_at || undefined}>{formatDate(title.submitted_at)}</time><Icon name="arrow" />
                </Link>
              </li>)}</ul>
            </div>}
            <div className="coordinator-dashboard-panel-footer"><button type="button" className="coordinator-dashboard-link" onClick={() => setCurrentPage('titleReview')}>View all titles<Icon name="arrow" /></button></div>
          </Card>
          <Card className="coordinator-dashboard-panel" aria-labelledby="coordinator-deadlines-heading">
            <div className="coordinator-dashboard-panel-heading"><h2 id="coordinator-deadlines-heading">Upcoming deadlines</h2>{data.deadlines.data && <span className="coordinator-dashboard-count">{upcomingDeadlines.length}</span>}</div>
            {data.deadlines.data === null ? <ResourceMessage resource={data.deadlines} label="Deadlines" onRetry={reload} /> : upcomingDeadlines.length === 0 ? (
              <div className="coordinator-dashboard-empty"><h3>No upcoming deadlines</h3><p>Add activity dates to keep the FYP schedule on track.</p></div>
            ) : <ul className="coordinator-dashboard-deadline-list">{upcomingDeadlines.slice(0, 4).map(event => <li key={event.id}>
              <button type="button" className="coordinator-dashboard-deadline-row" onClick={() => setCurrentPage('deadlines')}>
                <span className="coordinator-dashboard-calendar" aria-hidden="true"><strong>{new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit' }).format(event.cutoff)}</strong><span>{new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', month: 'short' }).format(event.cutoff)}</span></span>
                <span className="coordinator-dashboard-row-copy"><strong>{event.title}</strong><time dateTime={event.closes_at || event.deadline_date}>{event.closes_at ? `Closes ${formatDate(event.closes_at, true)}` : `Due ${formatDate(event.deadline_date)}`}</time></span>
                <span className="coordinator-dashboard-deadline-status"><Badge tone={event.state.status === 'Open' ? 'green' : event.state.status === 'Not open yet' ? 'blue' : 'gray'}>{event.state.status === 'Not open yet' ? 'Upcoming' : event.state.status}</Badge><Icon name="arrow" /></span>
              </button>
            </li>)}</ul>}
            <div className="coordinator-dashboard-panel-footer"><button type="button" className="coordinator-dashboard-link" onClick={() => setCurrentPage('deadlines')}>Manage deadlines<Icon name="arrow" /></button></div>
          </Card>
        </div>
      </section>
    </div>
  );
}
