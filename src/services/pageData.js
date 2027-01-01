import { useEffect, useLayoutEffect, useState } from 'react';

// Remembers what each page loaded, so opening a page again shows it at once.
// The server is still checked in the background, and the page updates if the
// answer is different. Everything is kept in memory only: it is gone after
// signing out, refreshing the browser or closing the tab.
const KEEP_MS = 10 * 60 * 1000;
const SKIP_CHECK_MS = 2 * 1000;
const SAME_READ_MS = 1000;
const NOT_KEPT = /^\/auth\/|^\/messages\/(?:unread-count|users)/;
// "Not found" and "not ready yet" are real answers, so they are remembered too.
const REAL_ANSWERS = [404, 409];
const MESSAGES = /^\/messages\//;
const SEPARATE_AREAS = ['/messages/', '/chatbot/'];

const saved = new Map(); // path -> { data or error, text, savedAt }
const loading = new Map(); // path -> request that is still running
const checking = new Map(); // path -> background check that is still running
const firstReads = new Map(); // path -> when the open page first asked for it
const reported = new Set(); // paths that already updated the open page
let owner = null;
let notifyTimer;
let onNewData = () => {};

export function forgetPageData(area = '') {
  for (const store of [saved, loading, checking]) {
    for (const path of store.keys()) if (path.startsWith(area)) store.delete(path);
  }
  if (!area) clearTimeout(notifyTimer);
}

function load(path, send) {
  if (!loading.has(path)) {
    const remember = (answer, text) => {
      // If this is no longer the current request, a change was saved while it was
      // loading and the answer may be old.
      if (loading.get(path) === job) saved.set(path, { ...answer, text, savedAt: Date.now() });
    };
    const job = send().then((data) => {
      remember({ data }, JSON.stringify(data));
      return data;
    }, (error) => {
      if (REAL_ANSWERS.includes(error.status)) remember({ error }, `${error.status} ${error.message}`);
      else if (loading.get(path) === job) saved.delete(path);
      throw error;
    }).finally(() => {
      if (loading.get(path) === job) loading.delete(path);
    });
    loading.set(path, job);
  }
  return loading.get(path);
}

function checkForNewData(path, send) {
  if (checking.has(path)) return;
  const shownText = saved.get(path).text;
  const job = load(path, send)
    .then(() => true, (error) => error.status === 403 || REAL_ANSWERS.includes(error.status))
    .then((isAnswer) => {
      const isDifferent = isAnswer && saved.get(path)?.text !== shownText;
      if (checking.get(path) !== job) return;
      checking.delete(path);
      if (!isDifferent || !firstReads.has(path) || reported.has(path)) return;
      reported.add(path);
      clearTimeout(notifyTimer);
      notifyTimer = setTimeout(() => onNewData(), 200);
    });
  checking.set(path, job);
}

export function readPageData(path, token, send) {
  if (NOT_KEPT.test(path)) return send();
  if (token !== owner) {
    forgetPageData();
    owner = token;
  }
  const now = Date.now();
  const entry = saved.get(path);
  const age = entry ? now - entry.savedAt : Infinity;
  if (!firstReads.has(path)) firstReads.set(path, now);
  const isFirstRead = now - firstReads.get(path) < SAME_READ_MS;
  // Later reads are refreshes, so they always ask the server.
  if (age < KEEP_MS && (isFirstRead || checking.has(path))) {
    // Messages already refresh themselves every few seconds.
    if (age > SKIP_CHECK_MS && !MESSAGES.test(path)) checkForNewData(path, send);
    return entry.error ? Promise.reject(entry.error) : Promise.resolve(structuredClone(entry.data));
  }
  return load(path, send).then((data) => structuredClone(data));
}

export async function changePageData(path, send) {
  const area = SEPARATE_AREAS.find((prefix) => path.startsWith(prefix));
  forgetPageData(area);
  try {
    return await send();
  } finally {
    forgetPageData(area);
  }
}

// Call this when the user opens a page, or opens a new view inside a page.
export function startPageVisit() {
  firstReads.clear();
  reported.clear();
}

// Returns a number that changes when the open page should be shown again with new data.
export function usePageData(visitKey) {
  const [version, setVersion] = useState(0);

  useLayoutEffect(() => {
    startPageVisit();
    clearTimeout(notifyTimer);
  }, [visitKey]);

  useEffect(() => {
    let inUse = false;
    const markInUse = () => { inUse = true; };
    const events = ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove'];
    events.forEach((name) => window.addEventListener(name, markInUse, { capture: true, passive: true }));
    onNewData = () => {
      firstReads.clear();
      // Never rebuild a page that someone is using: they could lose what they typed.
      if (inUse || window.scrollY > 0) window.dispatchEvent(new Event('pageDataChanged'));
      else setVersion((value) => value + 1);
    };
    return () => {
      onNewData = () => {};
      events.forEach((name) => window.removeEventListener(name, markInUse, { capture: true }));
    };
  }, [visitKey]);

  return version;
}
