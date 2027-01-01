import { useCallback, useEffect, useState } from 'react';
import { deadlineApi } from './api';

export const ACADEMIC_SUBMISSION_OPTIONS = [
  ['monitoring', 'Monitoring Submission'],
  ['viva', 'Viva Submission'],
  ['final_report', 'Final Report Submission'],
];

export const ACTIVITY_OPTIONS = [
  ['student_profile', 'Student Profile'],
  ['lecturer_title_submission', 'Supervisor Title Submission'],
  ['student_ranking', 'Pathway 1 - Student Ranking'],
  ['student_own_title_submission', 'Pathway 2 - Student Own Title Submission'],
  ['lecturer_ranking_review', 'Review - Pathway 1'],
  ['general', 'General Calendar Event'],
];

export const ROUND_ACTIVITIES = ['student_ranking', 'lecturer_ranking_review'];
export const RANKING_ROUNDS = [1, 2, 3];

export function formatMalaysiaTime(value, { compact = false, includeTimezone = true } = {}) {
  if (!value) return 'Not set';
  const normalized = value.length === 10 ? `${value}T00:00:00+08:00`
    : /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return 'Not set';
  const formatted = new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: compact ? undefined : '2-digit', hour12: true,
  }).format(date);
  return includeTimezone ? `${formatted} ${compact ? 'MYT' : 'MYT (UTC+08:00)'}` : formatted;
}

export function toMalaysiaInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 19);
}

export function fromMalaysiaInput(value) {
  return value ? `${value}+08:00` : null;
}

export function deadlineWindowStatus(policy, now = Date.now()) {
  if (!policy) return 'Loading policy…';
  if (policy.status === 'Policy unavailable') return policy.status;
  const timestamp = value => Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
  if (policy.opens_at && now < timestamp(policy.opens_at)) return 'Not open yet';
  if (policy.closes_at && now >= timestamp(policy.closes_at)) return 'Closed';
  if (ROUND_ACTIVITIES.includes(policy.activity_id) && policy.application_round > 1
    && !policy.deadline_id && !policy.opens_at && !policy.closes_at) return 'Not configured';
  return 'Open';
}

export function calendarDeadlineStatus(event, now) {
  if (event.superseded) return 'Previous window';
  if (event.allocation_locked || event.activity_id === 'general') return event.status;
  return deadlineWindowStatus(event, now);
}

export function livePolicyState(policy, now = Date.now()) {
  if (!policy) return { status: 'Loading policy…', can_submit: false, reason: 'Checking the saved deadline.' };
  if (policy.allocation_locked || policy.eligibility_locked || policy.activity_id === 'general' || policy.status === 'Completed') return policy;
  if (policy.opens_at && now < Date.parse(policy.opens_at)) {
    return { ...policy, status: 'Not open yet', can_submit: false, reason: 'The opening time has not been reached.' };
  }
  if (policy.closes_at && now >= Date.parse(policy.closes_at)) {
    return { ...policy, status: 'Closed', can_submit: false, reason: 'The submission cutoff has been reached.' };
  }
  // Server-side eligibility and round prerequisites remain authoritative. A clock
  // tick must never unlock a student who already has a project or a blocked round.
  if (!policy.can_submit) return policy;
  return { ...policy, status: 'Open', can_submit: true };
}

export function useActivityPolicies() {
  const [policies, setPolicies] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const refresh = useCallback(async () => {
    try {
      const data = await deadlineApi.getMyPolicies();
      setPolicies(data);
      setError('');
      return data;
    } catch (loadError) {
      setError(loadError.message || 'Unable to check submission deadlines.');
      return null;
    }
  }, []);
  useEffect(() => {
    let active = true;
    async function fetchPolicies() {
      try {
        const data = await deadlineApi.getMyPolicies();
        if (active) { setPolicies(data); setError(''); }
      } catch (loadError) {
        if (active) setError(loadError.message || 'Unable to check submission deadlines.');
      }
    }
    fetchPolicies();
    const poll = setInterval(fetchPolicies, 15000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('focus', fetchPolicies);
    window.addEventListener('pageDataChanged', fetchPolicies);
    return () => { active = false; clearInterval(poll); clearInterval(tick); window.removeEventListener('focus', fetchPolicies); window.removeEventListener('pageDataChanged', fetchPolicies); };
  }, []);
  return {
    refresh,
    getPolicy: (activity, projectPhase = 1) => {
      const policy = projectPhase === 1 ? policies?.[activity] : policies?.academic_projects?.[projectPhase]?.[activity];
      return error
        ? { ...(policy || {}), status: 'Policy unavailable', can_submit: false, reason: error }
        : livePolicyState(policy, now);
    },
  };
}
