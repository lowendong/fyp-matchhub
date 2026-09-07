import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Card, PageHeader, SectionTitle, StatusPill } from '../components/UI.jsx';
import { messageApi } from '../services/api.js';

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
  return date.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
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
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);
  const replyInputRef = useRef(null);
  const threadRef = useRef(null);

  const active = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) || null,
    [conversations, activeId]
  );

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

  async function sendReply() {
    const body = reply.trim();
    if (!active || (!body && !selectedFile)) return;

    try {
      setSending(true);
      setError('');
      if (selectedFile) {
        await messageApi.sendAttachment(active.id, body, selectedFile);
      } else {
        await messageApi.sendMessage(active.id, body);
      }
      setReply('');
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

  const sharedFileCount = messageRows.reduce(
    (total, message) => total + (message.attachments?.length || 0),
    0
  );

  return (
    <div className="project-browser-page messages-page-shell">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Messages</h1>
          <span>⌂ Messages</span>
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
                  placeholder="Search messages or people..."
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
                    <span className="avatar-soft green">{user.initials}</span>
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
                  <div className="avatar-soft blue">{item.display_initials}</div>
                  <div className="conversation-copy">
                    <div className="conversation-name-line">
                      <strong>{item.display_name}</strong>
                      <span>{formatConversationTime(item.last_message_at)}</span>
                    </div>
                    <p>{item.display_role}</p>
                    <em>{item.last_message || 'No messages yet'}</em>
                  </div>
                  {item.unread_count > 0 && <span className="conversation-unread-count">{item.unread_count}</span>}
                </button>
              ))}
              {loadingConversations && <p className="conversation-empty-note">Loading conversations...</p>}
              {!loadingConversations && filteredConversations.length === 0 && (
                <p className="conversation-empty-note">
                  No conversations yet. Select + to find a user and start messaging.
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
                    <div className="avatar-soft blue">{active.display_initials}</div>
                    <div>
                      <div className="chat-person-line">
                        <strong>{active.display_name}</strong>
                      </div>
                      <p>{active.display_role}</p>
                      <small>{active.display_email || active.title}</small>
                    </div>
                  </div>
                  <div className="chat-header-actions">
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => {
                        setReply('Can we schedule a meeting on ');
                        replyInputRef.current?.focus();
                      }}
                    >
                      📅 Schedule Meeting
                    </button>
                    <button type="button" className="secondary-btn small" onClick={() => fileInputRef.current?.click()}>
                      ↥ {sharedFileCount} Shared {sharedFileCount === 1 ? 'File' : 'Files'}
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
                    const showDay = index === 0
                      || malaysiaDateKey(messageRows[index - 1].created_at) !== malaysiaDateKey(message.created_at);
                    return (
                      <Fragment key={message.id}>
                        {showDay && <div className="chat-date-divider"><span>{formatMessageDay(message.created_at)}</span></div>}
                        <div className={`messenger-bubble-line ${outgoing ? 'outgoing' : 'incoming'}`}>
                          {!outgoing && <div className="avatar-soft blue">{message.sender.initials}</div>}
                          <div className={`messenger-bubble-block ${outgoing ? 'align-right' : ''}`}>
                            <div className={`message-meta-line ${outgoing ? 'right' : ''}`}>
                              <strong>{outgoing ? 'You' : message.sender.full_name}</strong>
                              <span>{formatMessageTime(message.created_at)}</span>
                            </div>
                            <div className={`bubble-card ${outgoing ? 'outgoing-card' : 'incoming-card'}`}>
                              {message.body && <p>{message.body}</p>}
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
                              {outgoing && <small>{message.read_by_count > 0 ? '✓✓ Read' : '✓ Sent'}</small>}
                            </div>
                          </div>
                          {outgoing && <div className="avatar-dark">{currentUser ? `${currentUser.first_name?.[0] || ''}${currentUser.last_name?.[0] || ''}`.toUpperCase() : 'ME'}</div>}
                        </div>
                      </Fragment>
                    );
                  })}
                </div>

                {selectedFile && (
                  <div className="selected-chat-file">
                    <span>📎 {selectedFile.name} ({formatFileSize(selectedFile.size)})</span>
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
                  <button type="button" className="attach-btn" onClick={() => fileInputRef.current?.click()} title="Attach file">📎</button>
                  <input
                    ref={replyInputRef}
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        sendReply();
                      }
                    }}
                    placeholder="Type your message..."
                  />
                  <button type="button" className="emoji-btn" onClick={() => setReply((current) => `${current}☺`)}>☺</button>
                  <button type="button" className="send-btn-pro" disabled={sending || (!reply.trim() && !selectedFile)} onClick={sendReply}>
                    {sending ? '…' : '➤'}
                  </button>
                </div>
              </>
            ) : (
              <div className="chat-empty-state full-height">
                <strong>Your messages</strong>
                <p>Select an existing conversation or press + to message any student, lecturer, coordinator, collaborator, or admin.</p>
                <button type="button" className="primary-btn" onClick={() => setShowUserSearch(true)}>Start New Conversation</button>
              </div>
            )}
          </Card>
        </div>
      </section>
    </div>
  );
}

export function ChatbotPage() {
  const [question, setQuestion] = useState('How is my suitability score calculated?');
  const replies = [
    'Your suitability score is calculated using project requirements, required skills, preferred skills, completed courses, academic background, experience, and your preference ranking.',
    'This assistant is currently UI-only. Later, it can retrieve verified data from the database to reduce unsupported answers.',
  ];

  return (
    <div className="page-stack">
      <PageHeader
        title="Q&A Chatbot Agent"
      />
      <div className="chat-layout">
        <Card className="chat-panel">
          <div className="chat-thread">
            <div className="chat-bubble user">{question}</div>
            {replies.map((reply) => <div className="chat-bubble bot" key={reply}>{reply}</div>)}
          </div>
          <div className="chat-input-row">
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about FYP process..." />
            <button className="primary-btn">Ask</button>
          </div>
        </Card>
        <Card>
          <SectionTitle title="Suggested questions" />
          <div className="suggestion-list">
            {['How do I rank my FYP titles?', 'Why am I matched to this project?', 'Can I propose my own title?', 'What documents should I upload?'].map((item) => (
              <button key={item} onClick={() => setQuestion(item)}>{item}</button>
            ))}
          </div>
        </Card>
      </div>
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
