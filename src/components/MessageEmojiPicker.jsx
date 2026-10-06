import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MESSAGE_EMOJI_CATEGORIES, MESSAGE_EMOJIS } from '../data/messageEmojis.js';

const emojiByValue = new Map(MESSAGE_EMOJIS.map(item => [item.emoji, item]));

function loadRecent(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? [...new Set(saved.filter(value => emojiByValue.has(value)))].slice(0, 24) : [];
  } catch {
    return [];
  }
}

export default function MessageEmojiPicker({ userId, onSelect, disabled = false }) {
  const storageKey = `fypMessageRecentEmojis:${userId || 'guest'}`;
  const [recent, setRecent] = useState(() => loadRecent(storageKey));
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState(() => loadRecent(storageKey).length ? 'recent' : 'smileys');
  const [search, setSearch] = useState('');
  const controlRef = useRef(null);
  const triggerRef = useRef(null);
  const searchRef = useRef(null);
  const gridRef = useRef(null);
  const popupId = useId();

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return undefined;
    // Keep the software keyboard out of the way of the picker on touch screens.
    if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus({ preventScroll: true });
    function dismissOutside(event) {
      if (!controlRef.current?.contains(event.target)) setOpen(false);
    }
    function dismissEscape(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissEscape);
    };
  }, [open]);

  const selectedCategory = MESSAGE_EMOJI_CATEGORIES.find(item => item.id === categoryId);
  const query = search.trim().toLowerCase();
  const visibleEmojis = useMemo(() => {
    if (query) {
      const words = query.split(/\s+/);
      return MESSAGE_EMOJIS.filter(item => words.every(word => `${item.emoji} ${item.name} ${item.keywords}`.toLowerCase().includes(word)));
    }
    return categoryId === 'recent' ? recent.map(value => emojiByValue.get(value)) : selectedCategory.emojis;
  }, [query, categoryId, recent, selectedCategory]);

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0;
  }, [categoryId, query]);

  function choose(item) {
    onSelect(item.emoji);
    const nextRecent = [item.emoji, ...recent.filter(value => value !== item.emoji)].slice(0, 24);
    setRecent(nextRecent);
    try { localStorage.setItem(storageKey, JSON.stringify(nextRecent)); } catch { /* Picking still works without storage. */ }
  }

  function moveEmojiFocus(event) {
    const moves = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!moves.includes(event.key)) return;
    const buttons = [...gridRef.current.querySelectorAll('button')];
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const columns = getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key] || 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, index + step));
    event.preventDefault();
    buttons[target]?.focus({ preventScroll: true });
    buttons[target]?.scrollIntoView({ block: 'nearest' });
  }

  return <div className="message-emoji-control" ref={controlRef}>
    <button type="button" className={`emoji-btn${open ? ' active' : ''}`} ref={triggerRef}
      aria-label="Choose emoji" title="Choose emoji" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? popupId : undefined} disabled={disabled} onClick={() => { if (!open) setSearch(''); setOpen(!open); }}>
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 3 4 3 4-3 4-3" /><path d="M8.5 9h.01M15.5 9h.01" strokeWidth="3" />
      </svg>
    </button>
    {open && !disabled && <div className="message-emoji-picker" id={popupId} role="dialog" aria-label="Emoji picker">
      <div className="message-emoji-heading"><strong>Emojis</strong><button type="button" aria-label="Close emoji picker" onClick={() => close(true)}>×</button></div>
      <input ref={searchRef} type="search" aria-label="Search emojis" placeholder="Search emojis" value={search} onChange={event => setSearch(event.target.value)} />
      <nav className="message-emoji-categories" aria-label="Emoji categories">
        <button type="button" aria-label="Recently used" title="Recently used" aria-pressed={!query && categoryId === 'recent'} onClick={() => { setCategoryId('recent'); setSearch(''); }}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        </button>
        {MESSAGE_EMOJI_CATEGORIES.map(item => <button type="button" key={item.id} aria-label={item.label} title={item.label}
          aria-pressed={!query && categoryId === item.id} onClick={() => { setCategoryId(item.id); setSearch(''); }}><span aria-hidden="true">{item.icon}</span></button>)}
      </nav>
      <p className="message-emoji-section-label">{query ? 'Search results' : categoryId === 'recent' ? 'Recently used' : selectedCategory.label}</p>
      {visibleEmojis.length ? <div className="message-emoji-grid" ref={gridRef} onKeyDown={moveEmojiFocus}>
        {visibleEmojis.map(item => <button type="button" key={item.emoji} aria-label={item.name} title={item.name}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}><span aria-hidden="true">{item.emoji}</span></button>)}
      </div> : <p className="message-emoji-empty" role="status">{query ? 'No emojis found. Try another search.' : 'Your recent emojis will appear here.'}</p>}
    </div>}
  </div>;
}
