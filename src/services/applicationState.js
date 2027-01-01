import { useEffect, useState } from 'react';
import { applicationApi } from './api';

export function useApplicationState() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const data = await applicationApi.getApplicationState();
        if (active) { setState(data); setError(''); }
      } catch (loadError) {
        if (active) setError(loadError.message || 'Unable to load your application rounds.');
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    }
    refresh();
    const interval = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageDataChanged', refresh);
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', refresh); window.removeEventListener('pageDataChanged', refresh); };
  }, []);
  return { state, error, loading };
}

export function getOwnProposals(state) {
  return state?.own_proposals || (state?.rounds || []).flatMap(round => round.proposals || []);
}

export function applicationResult(rankings = [], proposals = []) {
  const statuses = [...rankings.map(row => row.review_status), ...proposals.map(row => row.status)];
  if (statuses.includes('Approved')) return 'Approved';
  if (!statuses.length) return 'Not submitted';
  if (statuses.every(status => ['Rejected', 'Withdrawn', 'Closed'].includes(status))) return 'Unsuccessful';
  return 'Pending';
}
