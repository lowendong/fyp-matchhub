const toneMap = {
  blue: 'badge blue',
  green: 'badge green',
  amber: 'badge amber',
  red: 'badge red',
  purple: 'badge purple',
  gray: 'badge gray',
};

export function Badge({ children, tone = 'gray' }) {
  return <span className={toneMap[tone] || toneMap.gray}>{children}</span>;
}

export function Card({ children, className = '' }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function PageHeader({ eyebrow, title, description, action, backAction }) {
  return (
    <div className={`page-header${backAction ? ' with-back-row' : ''}`}>
      <div className="page-header-main-row">
        {backAction && <div className="page-header-back-row">{backAction}</div>}
        <div className="page-header-text-block">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
      </div>
      {action && <div className="page-action">{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, helper, tone = 'blue' }) {
  return (
    <Card className="stat-card">
      <div className={`stat-dot ${tone}`} />
      <p>{label}</p>
      <strong>{value}</strong>
      {helper && <span>{helper}</span>}
    </Card>
  );
}

export function ProgressBar({ value = 0, label }) {
  const safeValue = Math.max(0, Math.min(100, value));
  return (
    <div className="progress-wrap">
      <div className="progress-meta">
        <span>{label}</span>
        <strong>{safeValue}%</strong>
      </div>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${safeValue}%` }} />
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function SectionTitle({ title, subtitle }) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </div>
  );
}

export function Table({ columns, rows, renderRow }) {
  return (
    <div className="table-shell">
      <table>
        <thead>
          <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
        </thead>
        <tbody>{rows.map(renderRow)}</tbody>
      </table>
    </div>
  );
}

export function Avatar({ name }) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return <span className="avatar">{initials}</span>;
}

export function StatusPill({ status }) {
  const value = status.toLowerCase();
  let tone = 'gray';
  if (['open', 'active', 'verified', 'submitted', 'suggested', 'recommended match', 'ready to approve', 'assigned', 'approved'].some((x) => value.includes(x))) tone = 'green';
  if (['pending', 'under review', 'revision', 'closing soon', 'needs review', 'pending coordinator review', 'shortlisted', 'due today'].some((x) => value.includes(x))) tone = 'amber';
  if (['full', 'rejected', 'inactive', 'waitlist', 'waitlisted', 'closed', 'overdue'].some((x) => value.includes(x))) tone = 'red';
  if (['draft'].some((x) => value.includes(x))) tone = 'purple';
  return <Badge tone={tone}>{status}</Badge>;
}

export function ScoreRing({ value }) {
  return (
    <div className="score-ring" style={{ '--score': `${value}%` }}>
      <span>{value}</span>
    </div>
  );
}

export function EmptyState({ title, description }) {
  return (
    <div className="empty-state">
      <div>◇</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
