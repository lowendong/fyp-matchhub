import { useEffect } from 'react';
import { getApiAssetUrl } from '../services/api.js';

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

export function Card({ children, className = '', ...props }) {
  return <section {...props} className={`card ${className}`}>{children}</section>;
}

export function Breadcrumb({ children }) {
  const content = (Array.isArray(children) ? children : [children]).map((child) => (
    typeof child === 'string' ? child.replace(/^⌂\s*/, '') : child
  ));
  return (
    <span className="page-breadcrumb">
      <svg className="dashboard-breadcrumb-home" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3 10 12 3l9 7v11H3V10Z" />
        <path d="M8 17h8" />
      </svg>
      <span className="page-breadcrumb-separator" aria-hidden="true">•</span>
      <span className="page-breadcrumb-text">{content}</span>
    </span>
  );
}

export function PageHeader({ eyebrow, title, description, action, backAction }) {
  const hasBreadcrumbDescription = typeof description === 'string' && description.startsWith('⌂');
  return (
    <div className={`page-header${backAction ? ' with-back-row' : ''}`}>
      <div className="page-header-main-row">
        {backAction && <div className="page-header-back-row">{backAction}</div>}
        <div className="page-header-text-block">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
          {description && <p>{hasBreadcrumbDescription ? <Breadcrumb>{description}</Breadcrumb> : description}</p>}
          {!hasBreadcrumbDescription && <p className="page-header-breadcrumb"><Breadcrumb>{title}</Breadcrumb></p>}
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
          <tr>
            {columns.map((column, index) => {
              const isColumnDefinition = column && typeof column === 'object' && !Array.isArray(column) && 'label' in column;
              return (
                <th key={isColumnDefinition ? column.key : String(column || index)}>
                  {isColumnDefinition ? column.label : column}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{rows.map(renderRow)}</tbody>
      </table>
    </div>
  );
}

export function Avatar({ name = '', imageUrl = '', className = 'avatar', ...props }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const resolvedImageUrl = getApiAssetUrl(imageUrl);
  return (
    <span {...props} className={className} aria-label={props['aria-label'] || `${name || 'User'} profile picture`}>
      {initials || 'U'}
      {resolvedImageUrl && <img className="avatar-image" src={resolvedImageUrl} alt="" />}
    </span>
  );
}

export function ProfilePictureViewer({ name, imageUrl, onClose }) {
  useEffect(() => {
    const previousOverflow = document.documentElement.style.getPropertyValue('overflow');
    const previousOverflowPriority = document.documentElement.style.getPropertyPriority('overflow');

    function closeOnEscape(event) {
      if (event.key === 'Escape') onClose();
    }

    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      if (previousOverflow) {
        document.documentElement.style.setProperty('overflow', previousOverflow, previousOverflowPriority);
      } else {
        document.documentElement.style.removeProperty('overflow');
      }
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [onClose]);

  return (
    <div
      className="profile-picture-viewer-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="profile-picture-viewer" role="dialog" aria-modal="true" aria-label={`${name || 'User'} profile picture preview`}>
        <button
          type="button"
          className="profile-picture-viewer-close"
          onClick={onClose}
          aria-label="Close profile picture preview"
        >
          ×
        </button>
        <Avatar name={name} imageUrl={imageUrl} className="profile-picture-viewer-image" />
        <strong>{name}</strong>
      </section>
    </div>
  );
}

export function StatusPill({ status }) {
  const value = status.toLowerCase();
  let tone = 'gray';
  if (['open', 'active', 'verified', 'submitted', 'suggested', 'recommended match', 'ready to approve', 'assigned', 'approved'].some((x) => value.includes(x))) tone = 'green';
  if (['pending', 'under review', 'revision', 'closing soon', 'needs review', 'pending coordinator review', 'shortlisted', 'due today'].some((x) => value.includes(x))) tone = 'amber';
  if (['full', 'rejected', 'inactive', 'waitlist', 'waitlisted', 'closed', 'overdue'].some((x) => value.includes(x))) tone = 'red';
  if (['draft'].some((x) => value.includes(x))) tone = 'purple';
  if (['not open yet', 'policy unavailable'].includes(value)) tone = 'amber';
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
