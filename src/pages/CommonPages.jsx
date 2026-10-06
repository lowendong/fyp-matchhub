import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, ProfilePictureViewer, Breadcrumb, Card, Field, PageHeader, SectionTitle, StatusPill } from '../components/UI.jsx';
import { messageApi } from '../services/api.js';
import MessageEmojiPicker from '../components/MessageEmojiPicker.jsx';
export { default as ChatbotPage } from './ChatbotPage.jsx';

function formatMessageTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-MY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kuala_Lumpur',
  });
}

function malaysiaDateKey(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Kuala_Lumpur',
  }).format(date);
}

function formatMessageDay(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const key = malaysiaDateKey(value);
  const today = malaysiaDateKey();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = malaysiaDateKey(yesterdayDate);
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Kuala_Lumpur',
  });
}

function formatConversationTime(value) {
  if (!value) return '';
  const day = formatMessageDay(value);
  return day === 'Today' ? formatMessageTime(value) : day;
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MEETING_PROPOSAL_PREFIX = '[[FYP_MEETING_PROPOSAL_V1]]';
const MEETING_RESPONSE_PREFIX = '[[FYP_MEETING_RESPONSE_V1]]';

function parseMeetingMessage(body) {
  if (!body) return null;
  const types = [
    ['proposal', MEETING_PROPOSAL_PREFIX],
    ['response', MEETING_RESPONSE_PREFIX],
  ];
  for (const [type, prefix] of types) {
    if (!body.startsWith(prefix)) continue;
    try {
      return { type, data: JSON.parse(body.slice(prefix.length)) };
    } catch {
      return null;
    }
  }
  return null;
}

function formatLocalInput(date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function formatDateInput(date) {
  return formatLocalInput(date).slice(0, 10);
}

function createMeetingDraft(displayName, replacesId = null) {
  const firstStart = new Date(Date.now() + 60 * 60 * 1000);
  firstStart.setMinutes(Math.ceil(firstStart.getMinutes() / 15) * 15, 0, 0);
  const rangeEnd = new Date(firstStart);
  rangeEnd.setDate(rangeEnd.getDate() + 7);
  return {
    title: '',
    mode: 'options',
    note: '',
    replacesId,
    options: [{ start: formatLocalInput(firstStart), duration: 60 }],
    ranges: [{
      startDate: formatDateInput(firstStart),
      endDate: formatDateInput(rangeEnd),
      startTime: '09:00',
      endTime: '17:00',
    }],
  };
}

function formatMeetingDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kuala_Lumpur',
  });
}

function formatMeetingDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Kuala_Lumpur',
  });
}

function addMinutes(value, minutes) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setMinutes(date.getMinutes() + Number(minutes || 60));
  return date.toISOString();
}

function googleCalendarUrl(event, attendeeEmail = '') {
  const googleDate = (value) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title || 'FYP meeting',
    dates: `${googleDate(event.start)}/${googleDate(event.end)}`,
    details: event.note || 'Meeting scheduled through the FYP portal.',
  });
  if (attendeeEmail) params.set('add', attendeeEmail);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function conversationPreview(body) {
  const meeting = parseMeetingMessage(body);
  if (!meeting) return body || 'No messages yet';
  if (meeting.type === 'proposal') return 'Meeting time proposed';
  if (meeting.data.status === 'accepted') return 'Meeting accepted';
  return 'Meeting response sent';
}

function GoogleCalendarIcon() {
  return (
    <svg className="google-calendar-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M4 3h12v18H4z" />
      <path fill="#34A853" d="M4 3h16v5H4z" />
      <path fill="#EA4335" d="M16 3h4v18h-4z" />
      <path fill="#FBBC04" d="M4 17h16v4H4z" />
      <path fill="#fff" d="M7 8h9v9H7z" />
      <text x="11.5" y="15.2" textAnchor="middle" fill="#4285F4" fontSize="7" fontWeight="700">31</text>
    </svg>
  );
}

function MessageAvatar({ name, imageUrl, className, onOpen }) {
  const canOpen = Boolean(imageUrl);

  function openViewer(event) {
    if (!canOpen) return;
    event.preventDefault();
    event.stopPropagation();
    onOpen({ name, imageUrl });
  }

  return (
    <Avatar
      name={name}
      imageUrl={imageUrl}
      className={`${className}${canOpen ? ' clickable-message-avatar' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen ? 0 : undefined}
      aria-label={canOpen ? `View ${name} profile picture` : undefined}
      title={canOpen ? `View ${name} profile picture` : undefined}
      onClick={canOpen ? openViewer : undefined}
      onKeyDown={canOpen ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') openViewer(event);
      } : undefined}
    />
  );
}

export function MessagesPage({ currentUser }) {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messageRows, setMessageRows] = useState([]);
  const [reply, setReply] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [showUserSearch, setShowUserSearch] = useState(false);
  const [userResults, setUserResults] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [startingUserId, setStartingUserId] = useState(null);
  const [sending, setSending] = useState(false);
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [meetingDraft, setMeetingDraft] = useState(null);
  const [meetingActionId, setMeetingActionId] = useState(null);
  const [rangeSelections, setRangeSelections] = useState({});
  const [meetingError, setMeetingError] = useState('');
  const [meetingFieldErrors, setMeetingFieldErrors] = useState({});
  const meetingFieldRefs = useRef({});
  const [viewedProfilePicture, setViewedProfilePicture] = useState(null);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);
  const replyInputRef = useRef(null);
  const replySelectionRef = useRef({ start: 0, end: 0 });
  const threadRef = useRef(null);

  const active = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) || null,
    [conversations, activeId]
  );

  const meetingResponses = useMemo(() => {
    const responses = new Map();
    messageRows.forEach((message) => {
      const meeting = parseMeetingMessage(message.body);
      if (meeting?.type === 'response' && meeting.data.proposal_id) {
        responses.set(Number(meeting.data.proposal_id), meeting.data);
      }
    });
    return responses;
  }, [messageRows]);

  const filteredConversations = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();
    if (!search) return conversations;
    return conversations.filter((item) =>
      `${item.display_name} ${item.display_role} ${item.display_email} ${item.last_message}`
        .toLowerCase()
        .includes(search)
    );
  }, [conversations, searchTerm]);

  async function loadConversations(silent = false) {
    try {
      if (!silent) setLoadingConversations(true);
      const data = await messageApi.listConversations();
      const nextConversations = Array.isArray(data) ? data : [];
      setConversations(nextConversations);
      setActiveId((current) => {
        if (current && nextConversations.some((item) => item.id === current)) return current;
        return nextConversations[0]?.id || null;
      });
    } catch (loadError) {
      setError(loadError.message || 'Failed to load conversations.');
    } finally {
      if (!silent) setLoadingConversations(false);
    }
  }

  useEffect(() => {
    loadConversations();
    const intervalId = window.setInterval(() => loadConversations(true), 5000);
    return () => window.clearInterval(intervalId);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!activeId) {
      setMessageRows([]);
      return undefined;
    }

    let cancelled = false;
    async function loadMessages(showLoading = false) {
      try {
        if (showLoading) setLoadingMessages(true);
        const data = await messageApi.listMessages(activeId);
        if (!cancelled) {
          setMessageRows(Array.isArray(data) ? data : []);
          setError('');
          window.dispatchEvent(new Event('messagesChanged'));
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load messages.');
      } finally {
        if (!cancelled && showLoading) setLoadingMessages(false);
      }
    }

    loadMessages(true).then(() => loadConversations(true));
    const intervalId = window.setInterval(() => loadMessages(false), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [activeId, currentUser?.id]);

  useEffect(() => {
    const shouldSearch = showUserSearch || searchTerm.trim().length >= 2;
    if (!shouldSearch) {
      setUserResults([]);
      return undefined;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(async () => {
      try {
        setSearchingUsers(true);
        const data = await messageApi.searchUsers(searchTerm.trim());
        if (!cancelled) setUserResults(Array.isArray(data) ? data : []);
      } catch (searchError) {
        if (!cancelled) setError(searchError.message || 'Failed to search users.');
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [searchTerm, showUserSearch]);

  useEffect(() => {
    if (!threadRef.current) return;
    threadRef.current.scrollTo({
      top: threadRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messageRows.length, activeId]);

  async function startConversation(user) {
    try {
      setStartingUserId(user.id);
      setError('');
      const conversation = await messageApi.createConversation([user.id]);
      setConversations((current) => [
        conversation,
        ...current.filter((item) => item.id !== conversation.id),
      ]);
      setActiveId(conversation.id);
      setSearchTerm('');
      setShowUserSearch(false);
      setUserResults([]);
      await loadConversations(true);
    } catch (startError) {
      setError(startError.message || 'Failed to start conversation.');
    } finally {
      setStartingUserId(null);
    }
  }

  function rememberReplySelection(event) {
    replySelectionRef.current = { start: event.target.selectionStart, end: event.target.selectionEnd };
  }

  function insertReplyEmoji(emoji) {
    if (sending) return;
    const start = Math.min(replySelectionRef.current.start, reply.length);
    const end = Math.min(replySelectionRef.current.end, reply.length);
    const next = reply.slice(0, start) + emoji + reply.slice(end);
    const cursor = start + emoji.length;
    setReply(next);
    replySelectionRef.current = { start: cursor, end: cursor };
    requestAnimationFrame(() => {
      replyInputRef.current?.focus({ preventScroll: true });
      replyInputRef.current?.setSelectionRange(cursor, cursor);
    });
  }

  async function sendReply() {
    const body = reply.trim();
    if (sending || !active || (!body && !selectedFile)) return;

    try {
      setSending(true);
      setError('');
      if (selectedFile) {
        await messageApi.sendAttachment(active.id, body, selectedFile);
      } else {
        await messageApi.sendMessage(active.id, body);
      }
      setReply('');
      replySelectionRef.current = { start: 0, end: 0 };
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      const data = await messageApi.listMessages(active.id);
      setMessageRows(Array.isArray(data) ? data : []);
      await loadConversations(true);
      window.dispatchEvent(new Event('messagesChanged'));
      replyInputRef.current?.focus();
    } catch (sendError) {
      setError(sendError.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  }

  function openMeetingModal(replacesId = null) {
    if (!active) return;
    const draft = createMeetingDraft(active.display_name, replacesId);
    if (replacesId) {
      const originalMessage = messageRows.find((message) => message.id === replacesId);
      const originalMeeting = parseMeetingMessage(originalMessage?.body);
      draft.title = originalMeeting?.data?.title || 'Meeting';
    }
    setMeetingDraft(draft);
    setMeetingError('');
    setMeetingFieldErrors({});
    setMeetingModalOpen(true);
  }

  function updateMeetingOption(index, changes) {
    setMeetingDraft((current) => ({
      ...current,
      options: current.options.map((option, optionIndex) => (
        optionIndex === index ? { ...option, ...changes } : option
      )),
    }));
    if (changes.start && !Number.isNaN(Date.parse(changes.start))) setMeetingFieldErrors(current => ({ ...current, [`option-${index}`]: '' }));
  }

  function updateMeetingRange(index, changes) {
    setMeetingDraft((current) => ({
      ...current,
      ranges: current.ranges.map((range, rangeIndex) => (
        rangeIndex === index ? { ...range, ...changes } : range
      )),
    }));
    const next = { ...meetingDraft.ranges[index], ...changes };
    const from = Date.parse(`${next.startDate}T${next.startTime}`);
    const to = Date.parse(`${next.endDate}T${next.endTime}`);
    setMeetingFieldErrors(current => ({ ...current,
      ...(!Number.isNaN(from) ? { [`range-from-${index}`]: '' } : {}),
      ...(!Number.isNaN(to) && to > from ? { [`range-to-${index}`]: '' } : {}),
    }));
  }

  async function sendMeetingProposal(event) {
    event.preventDefault();
    if (!active || !meetingDraft) return;

    const title = meetingDraft.title.trim();
    const nextErrors = {};
    if (!title) nextErrors.title = 'Enter a meeting title.';
    if (meetingDraft.mode === 'options') {
      meetingDraft.options.forEach((option, index) => {
        if (!option.start || Number.isNaN(Date.parse(option.start))) nextErrors[`option-${index}`] = 'Choose a meeting date and time.';
      });
    } else {
      (meetingDraft.ranges || []).forEach((range, index) => {
        const from = Date.parse(`${range.startDate}T${range.startTime}`);
        const to = Date.parse(`${range.endDate}T${range.endTime}`);
        if (!range.startDate || !range.startTime || Number.isNaN(from)) nextErrors[`range-from-${index}`] = 'Choose a start date and time.';
        if (!range.endDate || !range.endTime || Number.isNaN(to)) nextErrors[`range-to-${index}`] = 'Choose an end date and time.';
        else if (!Number.isNaN(from) && to <= from) nextErrors[`range-to-${index}`] = 'Choose an end date and time after the start.';
      });
    }
    setMeetingFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setMeetingError('');
      meetingFieldRefs.current[Object.keys(nextErrors)[0]]?.focus();
      return;
    }

    let payload;
    if (meetingDraft.mode === 'options') {
      const options = meetingDraft.options
        .filter((option) => option.start)
        .map((option) => {
          const start = new Date(option.start);
          return {
            start: start.toISOString(),
            end: addMinutes(start, option.duration),
          };
        });
      if (options.length === 0) {
        setMeetingFieldErrors({ 'option-0': 'Add at least one date and time.' });
        meetingFieldRefs.current['option-0']?.focus();
        return;
      }
      payload = { mode: 'options', options };
    } else {
      const ranges = meetingDraft.ranges || [];
      if (ranges.length === 0) {
        setMeetingFieldErrors({ 'range-from-0': 'Add at least one date and time range.' });
        meetingFieldRefs.current['range-from-0']?.focus();
        return;
      }
      payload = {
        mode: 'range',
        ranges: ranges.map(({ startDate, endDate, startTime, endTime }) => ({
          start_date: startDate,
          end_date: endDate,
          start_time: startTime,
          end_time: endTime,
        })),
      };
    }

    try {
      setMeetingActionId('send');
      setMeetingError('');
      const body = `${MEETING_PROPOSAL_PREFIX}${JSON.stringify({
        ...payload,
        title,
        note: meetingDraft.note.trim(),
        timezone: 'Asia/Kuala_Lumpur',
        replaces_id: meetingDraft.replacesId || null,
      })}`;
      if (meetingDraft.replacesId) {
        await messageApi.sendMessage(active.id, 'Another date or time was suggested below.');
      }
      await messageApi.sendMessage(active.id, body);
      const data = await messageApi.listMessages(active.id);
      setMessageRows(Array.isArray(data) ? data : []);
      await loadConversations(true);
      window.dispatchEvent(new Event('messagesChanged'));
      setMeetingModalOpen(false);
      setMeetingDraft(null);
    } catch (sendError) {
      setMeetingError(sendError.message || 'Failed to send the meeting proposal.');
    } finally {
      setMeetingActionId(null);
    }
  }

  async function acceptMeetingProposal(message, proposal, selectedTime) {
    if (!active || !selectedTime?.start || !selectedTime?.end) return;
    const calendarTab = window.open('about:blank', '_blank');
    try {
      setMeetingActionId(message.id);
      setError('');
      const response = {
        status: 'accepted',
        proposal_id: message.id,
        title: proposal.title,
        note: proposal.note || '',
        selected: selectedTime,
      };
      await messageApi.sendMessage(
        active.id,
        `${MEETING_RESPONSE_PREFIX}${JSON.stringify(response)}`
      );
      const data = await messageApi.listMessages(active.id);
      setMessageRows(Array.isArray(data) ? data : []);
      await loadConversations(true);
      window.dispatchEvent(new Event('messagesChanged'));
      const url = googleCalendarUrl({
        title: proposal.title,
        note: proposal.note,
        start: selectedTime.start,
        end: selectedTime.end,
      }, active.display_email);
      if (calendarTab) calendarTab.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (acceptError) {
      if (calendarTab) calendarTab.close();
      setError(acceptError.message || 'Failed to accept the meeting proposal.');
    } finally {
      setMeetingActionId(null);
    }
  }

  function openAcceptedMeetingInCalendar(response) {
    if (!response?.selected) return;
    window.open(googleCalendarUrl({
      title: response.title,
      note: response.note,
      start: response.selected.start,
      end: response.selected.end,
    }, active?.display_email), '_blank', 'noopener,noreferrer');
  }

  async function downloadAttachment(attachment) {
    try {
      setError('');
      const blob = await messageApi.downloadAttachment(attachment.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attachment.original_filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError.message || 'Failed to download shared file.');
    }
  }

  return (
    <div className="project-browser-page messages-page-shell">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Messages</h1>
          <span><Breadcrumb>Messages</Breadcrumb></span>
        </div>
      </section>

      <section className="project-browser-content messages-content-wrap">
        <div className="communication-shell simple-two-column">
          <Card className="conversation-sidebar-card">
            <div className="message-search-row with-new-chat">
              <div className="message-search-box">
                <span>⌕</span>
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search users"
                />
              </div>
              <button
                type="button"
                className="message-new-chat-btn"
                onClick={() => setShowUserSearch((current) => !current)}
                aria-label="Start a new conversation"
                title="Start a new conversation"
              >
                +
              </button>
            </div>

            {(showUserSearch || searchTerm.trim().length >= 2) && (
              <div className="message-user-results">
                <strong>Start a conversation</strong>
                {searchingUsers && <p>Searching users...</p>}
                {!searchingUsers && userResults.map((user) => (
                  <button type="button" key={user.id} onClick={() => startConversation(user)}>
                    <Avatar name={user.full_name} imageUrl={user.profile_picture_url} className="avatar-soft green" />
                    <span>
                      <strong>{user.full_name}</strong>
                      <small>{user.role} • {user.email}</small>
                    </span>
                    <em>{startingUserId === user.id ? 'Opening...' : 'Message'}</em>
                  </button>
                ))}
                {!searchingUsers && userResults.length === 0 && <p>No matching user found.</p>}
              </div>
            )}

            <div className="conversation-list-pro">
              {filteredConversations.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={activeId === item.id ? 'conversation-row-pro active' : 'conversation-row-pro'}
                  onClick={() => setActiveId(item.id)}
                >
                  <MessageAvatar
                    name={item.display_name}
                    imageUrl={item.display_profile_picture_url}
                    className="avatar-soft blue"
                    onOpen={setViewedProfilePicture}
                  />
                  <div className="conversation-copy">
                    <div className="conversation-name-line">
                      <div className="conversation-name-role">
                        <strong>{item.display_name}</strong>
                        <span className="message-role-tag">{item.display_role}</span>
                      </div>
                      <span className="conversation-time">{formatConversationTime(item.last_message_at)}</span>
                    </div>
                    <em>{conversationPreview(item.last_message)}</em>
                  </div>
                  {item.unread_count > 0 && <span className="conversation-unread-count">{item.unread_count}</span>}
                </button>
              ))}
              {loadingConversations && <p className="conversation-empty-note">Loading conversations...</p>}
              {!loadingConversations && filteredConversations.length === 0 && (
                <p className="conversation-empty-note">
                  No conversations yet. Start a new conversation to send a message..
                </p>
              )}
            </div>

            <div className="conversation-footer-note">Showing {filteredConversations.length} of {conversations.length} conversations</div>
          </Card>

          <Card className="chat-workspace-card">
            {active ? (
              <>
                <div className="chat-workspace-header">
                  <div className="chat-header-identity">
                    <MessageAvatar
                      name={active.display_name}
                      imageUrl={active.display_profile_picture_url}
                      className="avatar-soft blue"
                      onOpen={setViewedProfilePicture}
                    />
                    <div>
                      <div className="chat-person-line">
                        <strong>{active.display_name}</strong>
                        <span className="message-role-tag">{active.display_role}</span>
                      </div>
                      <small>{active.display_email || active.title}</small>
                    </div>
                  </div>
                  <div className="chat-header-actions">
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => openMeetingModal()}
                    >
                      📅 Schedule Meeting
                    </button>
                  </div>
                </div>

                {error && <div className="chat-inline-error">{error}</div>}

                <div className="messenger-thread-pro" ref={threadRef}>
                  {loadingMessages && <p className="conversation-empty-note">Loading messages...</p>}
                  {!loadingMessages && messageRows.length === 0 && (
                    <div className="chat-empty-state">
                      <strong>Start the conversation</strong>
                      <p>Send a message or share a file with {active.display_name}.</p>
                    </div>
                  )}
                  {messageRows.map((message, index) => {
                    const outgoing = message.sender.id === currentUser?.id;
                    const alignRight = outgoing;
                    const meeting = parseMeetingMessage(message.body);
                    const proposalResponse = meeting?.type === 'proposal'
                      ? meetingResponses.get(message.id)
                      : null;
                    const showDay = index === 0
                      || malaysiaDateKey(messageRows[index - 1].created_at) !== malaysiaDateKey(message.created_at);
                    return (
                      <Fragment key={message.id}>
                        {showDay && <div className="chat-date-divider"><span>{formatMessageDay(message.created_at)}</span></div>}
                        <div className={`messenger-bubble-line ${alignRight ? 'outgoing' : 'incoming'}`}>
                          {!alignRight && (
                            <MessageAvatar
                              name={message.sender.full_name}
                              imageUrl={message.sender.profile_picture_url}
                              className="avatar-soft blue"
                              onOpen={setViewedProfilePicture}
                            />
                          )}
                          <div className={`messenger-bubble-block ${alignRight ? 'align-right' : ''}`}>
                            <div className={`message-meta-line ${alignRight ? 'right' : ''}`}>
                              <strong>{outgoing ? 'You' : message.sender.full_name}</strong>
                            </div>
                            {meeting?.type === 'proposal' ? (
                              <div className={`meeting-message-card ${alignRight ? 'outgoing-meeting-card' : 'incoming-meeting-card'}${outgoing ? ' self-meeting-card' : ''}`}>
                                <div className="meeting-message-heading">
                                  <span className="meeting-calendar-symbol" aria-hidden="true">📅</span>
                                  <div>
                                    <strong>{meeting.data.title}</strong>
                                  </div>
                                  {proposalResponse?.status === 'accepted' && (
                                    <span className="meeting-status-tag">Accepted</span>
                                  )}
                                </div>

                                {meeting.data.note && <p className="meeting-message-note">{meeting.data.note}</p>}

                                {proposalResponse?.status === 'accepted' ? (
                                  <div className="meeting-accepted-panel">
                                    <span className="meeting-accepted-time">◷ {formatMeetingDateTime(proposalResponse.selected?.start)}</span>
                                    {outgoing && (
                                      <button className="google-calendar-btn" type="button" onClick={() => openAcceptedMeetingInCalendar(proposalResponse)}>
                                        <GoogleCalendarIcon />
                                        <span>Add to Google Calendar</span>
                                      </button>
                                    )}
                                  </div>
                                ) : meeting.data.mode === 'options' ? (
                                  <div className="meeting-option-list">
                                    {(meeting.data.options || []).map((option, optionIndex) => (
                                      <div className="meeting-option-row" key={`${message.id}-${option.start}`}>
                                        <div className="meeting-option-details">
                                          <strong>Option {optionIndex + 1}</strong>
                                          <time dateTime={option.start}>{formatMeetingDateTime(option.start)}</time>
                                        </div>
                                        {!outgoing && (
                                          <button
                                            type="button"
                                            disabled={meetingActionId === message.id}
                                            onClick={() => acceptMeetingProposal(message, meeting.data, option)}
                                          >
                                            Accept
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="meeting-range-list">
                                    {(meeting.data.ranges || (meeting.data.range ? [meeting.data.range] : [])).map((range, rangeIndex) => {
                                      const selectionKey = `${message.id}-${rangeIndex}`;
                                      const defaultSelection = `${range.start_date}T${range.start_time}`;
                                      return (
                                        <div className="meeting-range-panel" key={selectionKey}>
                                          <p>
                                            <strong>Available range {rangeIndex + 1}</strong>
                                            {formatMeetingDate(range.start_date)} - {formatMeetingDate(range.end_date)}, {' '}
                                            {range.start_time}–{range.end_time}
                                          </p>
                                          {!outgoing && (
                                            <div className="meeting-range-choice">
                                              <input
                                                type="datetime-local"
                                                min={`${range.start_date}T${range.start_time}`}
                                                max={`${range.end_date}T${range.end_time}`}
                                                value={rangeSelections[selectionKey] || defaultSelection}
                                                onChange={(event) => setRangeSelections((current) => ({
                                                  ...current,
                                                  [selectionKey]: event.target.value,
                                                }))}
                                              />
                                              <button
                                                type="button"
                                                disabled={meetingActionId === message.id}
                                                onClick={() => {
                                                  const startValue = rangeSelections[selectionKey] || defaultSelection;
                                                  acceptMeetingProposal(message, meeting.data, {
                                                    start: new Date(startValue).toISOString(),
                                                    end: addMinutes(startValue, 60),
                                                  });
                                                }}
                                              >
                                                Accept
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {!outgoing && !proposalResponse && (
                                  <button
                                    type="button"
                                    className="meeting-suggest-btn"
                                    onClick={() => openMeetingModal(message.id)}
                                  >
                                    Suggest another time
                                  </button>
                                )}
                              </div>
                            ) : meeting?.type === 'response' ? (
                              <div className={`meeting-response-card${outgoing ? ' self-meeting-card' : ''}`}>
                                <div className="meeting-response-heading">
                                  <strong>{meeting.data.title || 'Meeting'}</strong>
                                  <span className="meeting-status-tag">Accepted</span>
                                </div>
                                <span className="meeting-accepted-time">◷ {formatMeetingDateTime(meeting.data.selected?.start)}</span>
                                {outgoing && (
                                  <button className="google-calendar-btn" type="button" onClick={() => openAcceptedMeetingInCalendar(meeting.data)}>
                                    <GoogleCalendarIcon />
                                    <span>Add to Google Calendar</span>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className={`bubble-card ${outgoing ? 'outgoing-card' : 'incoming-card'}`}>
                                {message.body && (
                                <div className={outgoing ? 'outgoing-message-row' : ''}>
                                  <p>{message.body}</p>
                                  {outgoing && (
                                    <small aria-label={message.read_by_count > 0 ? 'Read' : 'Sent'}>
                                      {message.read_by_count > 0 ? '✓✓' : '✓'}
                                    </small>
                                  )}
                                </div>
                              )}
                              {(message.attachments || []).map((attachment) => (
                                <div className="attachment-card-line" key={attachment.id}>
                                  <span className="file-icon-doc">F</span>
                                  <div>
                                    <strong>{attachment.original_filename}</strong>
                                    <small>{formatFileSize(attachment.size_bytes)}</small>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => downloadAttachment(attachment)}
                                    aria-label={`Download ${attachment.original_filename}`}
                                    title="Download file"
                                  >
                                    ⇩
                                  </button>
                                </div>
                              ))}
                              {outgoing && !message.body && (
                                <small aria-label={message.read_by_count > 0 ? 'Read' : 'Sent'}>
                                  {message.read_by_count > 0 ? '✓✓' : '✓'}
                                </small>
                              )}
                              </div>
                            )}
                            <div className={`message-time-line ${alignRight ? 'right' : ''}`}>
                              {formatMessageTime(message.created_at)}
                            </div>
                          </div>
                          {alignRight && (
                            <MessageAvatar
                              name={message.sender.full_name}
                              imageUrl={message.sender.profile_picture_url}
                              className="avatar-dark"
                              onOpen={setViewedProfilePicture}
                            />
                          )}
                        </div>
                      </Fragment>
                    );
                  })}
                </div>

                {selectedFile && (
                  <div className="selected-chat-file">
                    <span className="selected-chat-file-name">
                      <svg className="paperclip-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                      </svg>
                      {selectedFile.name} ({formatFileSize(selectedFile.size)})
                    </span>
                    <button type="button" onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}>Remove</button>
                  </div>
                )}

                <div className="pro-chat-input-row">
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.zip,.png,.jpg,.jpeg,.gif,.webp"
                    onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                  />
                  <button type="button" className="attach-btn" onClick={() => fileInputRef.current?.click()} title="Attach file" aria-label="Attach file">
                    <svg className="paperclip-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                  </button>
                  <input
                    ref={replyInputRef}
                    value={reply}
                    onChange={(event) => { setReply(event.target.value); rememberReplySelection(event); }}
                    onSelect={rememberReplySelection}
                    onBlur={rememberReplySelection}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        sendReply();
                      }
                    }}
                    placeholder="Type your message..."
                    aria-label="Message"
                  />
                  <MessageEmojiPicker key={`${currentUser?.id}:${activeId}`} userId={currentUser?.id} onSelect={insertReplyEmoji} disabled={sending} />
                  <button type="button" className="send-btn-pro" aria-label="Send message" title="Send message" disabled={sending || (!reply.trim() && !selectedFile)} onClick={sendReply}>
                    {sending ? '…' : '➤'}
                  </button>
                </div>
              </>
            ) : (
              <div className="chat-empty-state full-height">
                <strong>Select a conversation</strong>
                <p>Choose a conversation from the list or start a new one.</p>
                <button type="button" className="primary-btn" onClick={() => setShowUserSearch(true)}>Start New Conversation</button>
              </div>
            )}
          </Card>
        </div>
      </section>

      {meetingModalOpen && meetingDraft && (
        <div
          className="meeting-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && meetingActionId !== 'send') {
              setMeetingModalOpen(false);
            }
          }}
        >
          <form className="meeting-modal" onSubmit={sendMeetingProposal}>
            <div className="meeting-modal-header">
              <div>
                <h2>{meetingDraft.replacesId ? 'Suggest another time' : 'Schedule a meeting'}</h2>
              </div>
              <button
                type="button"
                onClick={() => setMeetingModalOpen(false)}
                aria-label="Close meeting scheduler"
              >
                ×
              </button>
            </div>

            {!meetingDraft.replacesId && (
              <Field label="Meeting title" className="meeting-form-field" error={meetingFieldErrors.title}>
                <input
                  ref={element => { meetingFieldRefs.current.title = element; }}
                  type="text"
                  maxLength={150}
                  value={meetingDraft.title}
                  onChange={(event) => {
                    setMeetingDraft((current) => ({ ...current, title: event.target.value }));
                    if (event.target.value.trim()) setMeetingFieldErrors(current => ({ ...current, title: '' }));
                  }}
                  placeholder="Enter meeting title"
                  required
                />
              </Field>
            )}

            <div className="meeting-mode-tabs" role="tablist" aria-label="Meeting date selection mode">
              <button
                type="button"
                className={meetingDraft.mode === 'options' ? 'active' : ''}
                onClick={() => { setMeetingDraft((current) => ({ ...current, mode: 'options' })); setMeetingFieldErrors({}); }}
              >
                Specific times
              </button>
              <button
                type="button"
                className={meetingDraft.mode === 'range' ? 'active' : ''}
                onClick={() => { setMeetingDraft((current) => ({ ...current, mode: 'range' })); setMeetingFieldErrors({}); }}
              >
                Date and time range
              </button>
            </div>

            {meetingDraft.mode === 'options' ? (
              <div className="meeting-option-editor">
                {meetingDraft.options.map((option, index) => (
                  <div className="meeting-option-editor-row" key={index}>
                    <Field label={`Date and time ${index + 1}`} error={meetingFieldErrors[`option-${index}`]}>
                      <input
                        ref={element => { meetingFieldRefs.current[`option-${index}`] = element; }}
                        type="datetime-local"
                        min={formatLocalInput(new Date())}
                        value={option.start}
                        onChange={(event) => updateMeetingOption(index, { start: event.target.value })}
                        required
                      />
                    </Field>
                    <Field label="Duration">
                      <select
                        value={option.duration}
                        onChange={(event) => updateMeetingOption(index, { duration: Number(event.target.value) })}
                      >
                        <option value={30}>30 minutes</option>
                        <option value={45}>45 minutes</option>
                        <option value={60}>1 hour</option>
                        <option value={90}>1.5 hours</option>
                        <option value={120}>2 hours</option>
                      </select>
                    </Field>
                    {meetingDraft.options.length > 1 && (
                      <button
                        type="button"
                        className="meeting-remove-option"
                        onClick={() => setMeetingDraft((current) => ({
                          ...current,
                          options: current.options.filter((_, optionIndex) => optionIndex !== index),
                        }))}
                        aria-label={`Remove date and time ${index + 1}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                {meetingDraft.options.length < 5 && (
                  <button
                    type="button"
                    className="meeting-add-option"
                    onClick={() => setMeetingDraft((current) => {
                      const lastOption = current.options[current.options.length - 1];
                      const nextStart = new Date(lastOption.start);
                      nextStart.setDate(nextStart.getDate() + 1);
                      return {
                        ...current,
                        options: [
                          ...current.options,
                          { start: formatLocalInput(nextStart), duration: lastOption.duration },
                        ],
                      };
                    })}
                  >
                    + Add another time
                  </button>
                )}
              </div>
            ) : (
              <div className="meeting-range-editor-list">
                {meetingDraft.ranges.map((range, index) => (
                  <div className="meeting-range-editor" key={index}>
                    <div className="meeting-range-editor-heading">
                      <strong>Date and time range {index + 1}</strong>
                      {meetingDraft.ranges.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setMeetingDraft((current) => ({
                            ...current,
                            ranges: current.ranges.filter((_, rangeIndex) => rangeIndex !== index),
                          }))}
                          aria-label={`Remove date and time range ${index + 1}`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <Field label="From" error={meetingFieldErrors[`range-from-${index}`]}>
                      <input
                        ref={element => { meetingFieldRefs.current[`range-from-${index}`] = element; }}
                        type="datetime-local"
                        value={`${range.startDate}T${range.startTime}`}
                        onChange={(event) => {
                          const [startDate, startTime] = event.target.value.split('T');
                          updateMeetingRange(index, { startDate, startTime });
                        }}
                        required
                      />
                    </Field>
                    <Field label="To" error={meetingFieldErrors[`range-to-${index}`]}>
                      <input
                        ref={element => { meetingFieldRefs.current[`range-to-${index}`] = element; }}
                        type="datetime-local"
                        min={`${range.startDate}T${range.startTime}`}
                        value={`${range.endDate}T${range.endTime}`}
                        onChange={(event) => {
                          const [endDate, endTime] = event.target.value.split('T');
                          updateMeetingRange(index, { endDate, endTime });
                        }}
                        required
                      />
                    </Field>
                  </div>
                ))}
                {meetingDraft.ranges.length < 5 && (
                  <button
                    type="button"
                    className="meeting-add-option"
                    onClick={() => setMeetingDraft((current) => {
                      const lastRange = current.ranges[current.ranges.length - 1];
                      const nextStart = new Date(`${lastRange.startDate}T00:00:00`);
                      const nextEnd = new Date(`${lastRange.endDate}T00:00:00`);
                      nextStart.setDate(nextStart.getDate() + 7);
                      nextEnd.setDate(nextEnd.getDate() + 7);
                      return {
                        ...current,
                        ranges: [
                          ...current.ranges,
                          {
                            ...lastRange,
                            startDate: formatDateInput(nextStart),
                            endDate: formatDateInput(nextEnd),
                          },
                        ],
                      };
                    })}
                  >
                    + Add another date and time range
                  </button>
                )}
              </div>
            )}

            <label className="meeting-form-field">
              <span>Note (optional)</span>
              <textarea
                rows={3}
                maxLength={500}
                value={meetingDraft.note}
                onChange={(event) => setMeetingDraft((current) => ({
                  ...current,
                  note: event.target.value,
                }))}
                placeholder="Add an agenda or meeting details."
              />
            </label>

            {meetingError && <div className="meeting-modal-error">{meetingError}</div>}

            <div className="meeting-modal-actions">
              <button type="button" className="secondary-btn" onClick={() => setMeetingModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="primary-btn" disabled={meetingActionId === 'send'}>
                {meetingActionId === 'send' ? 'Sending...' : 'Send'}
              </button>
            </div>
          </form>
        </div>
      )}

      {viewedProfilePicture && (
        <ProfilePictureViewer
          name={viewedProfilePicture.name}
          imageUrl={viewedProfilePicture.imageUrl}
          onClose={() => setViewedProfilePicture(null)}
        />
      )}
    </div>
  );
}

export function NotFoundPage({ setCurrentPage }) {
  return (
    <Card className="empty-page">
      <StatusPill status="Draft" />
      <h1>Page not found</h1>
      <p>This screen is not available in the current workspace.</p>
      <button className="primary-btn" onClick={() => setCurrentPage('dashboard')}>Go to dashboard</button>
    </Card>
  );
}
