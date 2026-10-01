import { useCallback, useEffect, useState } from 'react';
import { deadlineApi } from './api';

export const ACTIVITY_OPTIONS = [
  ['lecturer_title_submission', 'Supervisor Title Submission'],
  ['student_own_title_submission', 'Student Own Title Submission'],
  ['student_ranking', 'Student Ranking'],
  ['monitoring', 'Monitoring Submission'],
  ['viva', 'Viva Submission'],
  ['final_report', 'Final Report Submission'],
  ['general', 'General Calendar Event'],
];

export function formatMalaysiaTime(value) {
  if (!value) return 'Not set';
  const normalized = value.length === 10 ? `${value}T00:00:00+08:00`
    : /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return `${new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
  }).format(date)} MYT (UTC+08:00)`;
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

export function livePolicyState(policy, now = Date.now()) {
  if (!policy) return { status: 'Loading policy…', can_submit: false, reason: 'Checking the saved deadline.' };
  if (policy.allocation_locked || policy.activity_id === 'general') return policy;
  if (policy.opens_at && now < Date.parse(policy.opens_at)) {
    return { ...policy, status: 'Not open yet', can_submit: false, reason: 'The opening time has not been reached.' };
  }
  if (policy.closes_at && now >= Date.parse(policy.closes_at)) {
    return { ...policy, status: 'Closed', can_submit: false, reason: 'The submission cutoff has been reached.' };
  }
  return { ...policy, status: 'Open', can_submit: true, reason: 'Submissions are open.' };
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
    return () => { active = false; clearInterval(poll); clearInterval(tick); window.removeEventListener('focus', fetchPolicies); };
  }, []);
  return {
    refresh,
    getPolicy: activity => error
      ? { ...(policies?.[activity] || {}), status: 'Policy unavailable', can_submit: false, reason: error }
      : livePolicyState(policies?.[activity], now),
  };
}
