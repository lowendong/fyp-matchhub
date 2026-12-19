import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { authApi, authStorage, getApiAssetUrl } from '../services/api.js';
import { getFieldValidationMessage } from '../services/formValidation.js';

const toneMap = {
  blue: 'badge blue',
  green: 'badge green',
  amber: 'badge amber',
  red: 'badge red',
  purple: 'badge purple',
  gray: 'badge gray',
};

export function Badge({ children, tone = 'gray' }) {
  const label = children === 'Not open yet' ? 'Upcoming' : children;
  return <span className={toneMap[tone] || toneMap.gray}>{label}</span>;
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

export function Field({ label, children, hint, error = '', errorId, className = '', required = false, invalid = false }) {
  const id = useId();
  const [nativeError, setNativeError] = useState('');
  const fieldRef = useRef(null);
  const message = error || nativeError;
  const isInvalid = Boolean(message || invalid);
  const messageId = errorId || `${id}-error`;
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;

  useEffect(() => {
    if (!nativeError) return;
    const controls = [...(fieldRef.current?.querySelectorAll('input, select, textarea') || [])];
    if (controls.every(control => control.validity.valid)) setNativeError('');
  }, [children, nativeError]);

  function annotateControls(content) {
    return Children.map(content, child => {
      if (!isValidElement(child)) return child;
      const control = ['input', 'select', 'textarea'].includes(child.type);
      if (control) {
        const descriptions = [child.props['aria-describedby'], hint && hintId, message && messageId].filter(Boolean).join(' ');
        return cloneElement(child, {
          'aria-invalid': isInvalid ? true : child.props['aria-invalid'],
          'aria-required': required && !child.props.readOnly && !child.props.disabled ? true : child.props['aria-required'],
          'aria-describedby': descriptions || undefined,
          'aria-labelledby': child.props['aria-labelledby'] || (child.props['aria-label'] ? undefined : labelId),
        });
      }
      return child.props.children ? cloneElement(child, { children: annotateControls(child.props.children) }) : child;
    });
  }

  function handleInvalid(event) {
    event.preventDefault();
    const control = event.target;
    setNativeError(getFieldValidationMessage(control, label));
    const first = control.form?.querySelector('input:invalid:not(:disabled), select:invalid:not(:disabled), textarea:invalid:not(:disabled)');
    if (!first || first === control) requestAnimationFrame(() => control.focus());
  }

  return (
    <label ref={fieldRef} className={`field ${className}${isInvalid ? ' field-invalid' : ''}`}
      onInvalidCapture={handleInvalid}
      onChangeCapture={event => {
        if (nativeError && event.target.validity) setNativeError(event.target.validity.valid ? '' : getFieldValidationMessage(event.target, label));
      }}>
      <span id={labelId}>{label}{required && <span className="field-required-mark" aria-hidden="true"> *</span>}</span>
      {annotateControls(children)}
      {hint && <small id={hintId}>{hint}</small>}
      {message && <small id={messageId} className="field-error" role="alert">{message}</small>}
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

export function Table({ columns, rows, renderRow, emptyMessage }) {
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
        <tbody>{rows.length === 0 && emptyMessage
          ? <tr><td colSpan={columns.length} className="empty-table-message">{emptyMessage}</td></tr>
          : rows.map(renderRow)}</tbody>
      </table>
    </div>
  );
}

export function Avatar({ name = '', imageUrl = '', className = 'avatar', ...props }) {
  const profilePicture = /^\/auth\/users\/\d+\/profile-picture(?:\?v=-?\d+)?$/.test(imageUrl);
  const token = profilePicture ? authStorage.getToken() : null;
  const [photo, setPhoto] = useState(null);

  useEffect(() => {
    setPhoto(null);
    if (!token) return;

    const controller = new AbortController();
    let objectUrl;
    authApi.getProfilePicture(imageUrl, controller.signal)
      .then(blob => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setPhoto({ imageUrl, token, objectUrl });
      })
      .catch(() => {
        // Keep the initials visible when a photo cannot be loaded.
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageUrl, token]);

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  let resolvedImageUrl = '';
  if (!profilePicture) {
    resolvedImageUrl = getApiAssetUrl(imageUrl);
  } else if (photo?.imageUrl === imageUrl && photo.token === token) {
    resolvedImageUrl = photo.objectUrl;
  }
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
