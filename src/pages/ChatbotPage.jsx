import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, PageHeader, SectionTitle } from '../components/UI.jsx';
import { chatbotApi } from '../services/api.js';

const chatContent = {
  student: {
    description: 'Ask about applications, your progress, and the FYP process.',
    greeting: 'Hi! Ask me about ranking titles, proposing your own project, uploading documents, or your application status.',
    suggestions: [
      'How do I rank my FYP titles?',
      'Why am I matched to this project?',
      'Can I propose my own title?',
      'What documents should I upload?',
      'How is my suitability score calculated?',
    ],
  },
  collaborator: {
    description: 'Ask about project progress, templates, and contacting your project team.',
    greeting: 'Hi! Ask me how to find your related projects, check submission progress, open templates, or contact your project team.',
    suggestions: [
      'How do I check project progress?',
      'Why is a project missing from my list?',
      'Where can I find templates?',
      'How do I contact the student or supervisor?',
    ],
  },
};

export function canUseChatbot(role) {
  return Object.hasOwn(chatContent, role);
}

export default function ChatbotPage({ currentUser }) {
  const role = currentUser?.role;
  return (
    <div className="page-stack qa-chatbot">
      <PageHeader title="Q&A Chatbot Agent" />
      {canUseChatbot(role) ? (
        <div className="chat-layout"><ChatConversation key={`${role}:${currentUser.id}`} role={role} /></div>
      ) : <Card><p>The Q&A chatbot is available to students and collaborators.</p></Card>}
    </div>
  );
}

export function FloatingChatbot({ role }) {
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const panelId = useId();
  const panel = useRef(null);
  const launcher = useRef(null);

  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) {
      close();
    } else {
      setStarted(true);
      setOpen(true);
    }
  }

  function handleKeyDown(event) {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  }

  return (
    <div className="floating-chat" onKeyDown={handleKeyDown}>
      <button
        ref={launcher}
        type="button"
        className="floating-chat-button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${open ? 'Close' : 'Open'} Q&A Chatbot Agent`}
        title="Q&A Chatbot Agent"
      >
        <span aria-hidden="true">💬</span>
      </button>
      <section
        ref={panel}
        id={panelId}
        className="qa-chatbot qa-chat-popup"
        role="dialog"
        aria-label="Q&A Chatbot Agent"
        tabIndex={-1}
        hidden={!open}
      >
        {started && <ChatConversation role={role} onClose={close} visible={open} />}
      </section>
    </div>
  );
}

function ChatConversation({ role, onClose, visible = true }) {
  const popup = Boolean(onClose);
  const { description, greeting, suggestions } = chatContent[role];
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const thread = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([chatbotApi.status(), chatbotApi.history()])
      .then(([state, history]) => {
        if (!cancelled) { setStatus(state); setTurns(history); }
      })
      .catch((err) => {
        if (!cancelled) { setError(err.message || 'Could not load chat. Please try again.'); setStatus(null); }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reload]);

  useEffect(() => {
    if (visible && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [turns, pendingQuestion, error, visible]);

  async function ask(event) {
    event.preventDefault();
    const value = question.trim();
    if (!value || inFlight.current || loading) return;
    inFlight.current = true;
    setSending(true);
    setError('');
    setPendingQuestion(value);
    setQuestion('');
    try {
      const reply = await chatbotApi.ask(value);
      if (mounted.current) setTurns((current) => [...current, reply].slice(-50));
    } catch (err) {
      if (mounted.current) {
        setError(err.message || 'Could not get an answer. Please try again.');
        setQuestion(value);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        setSending(false);
        setPendingQuestion('');
        requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      }
    }
  }

  function selectSuggestion(item) {
    setQuestion(item);
    input.current?.focus({ preventScroll: true });
  }

  const setupNotice = !loading && !status?.ready && (
    <div className="qa-notice" role="status">
      <p>{status?.message || 'Could not connect to the chatbot backend.'}</p>
      <button type="button" className="secondary-btn" onClick={() => setReload((value) => value + 1)}>Check again</button>
    </div>
  );
  const inlineError = error && <div className="chat-inline-error" role="alert">{error}</div>;

  return (
    <>
      <Card className="chat-panel">
        <div className="qa-chat-heading">
          {popup ? (
            <>
              <h2>Q&A Chatbot Agent</h2>
              <button type="button" className="qa-close-button" onClick={onClose} aria-label="Close conversation" title="Close conversation">
                <span aria-hidden="true">×</span>
              </button>
            </>
          ) : (
            <>
              <div><strong>Your FYP assistant</strong><p>{description}</p></div>
              <span className="qa-status">{loading ? 'Connecting…' : status?.ready ? 'Gemini' : 'Setup needed'}</span>
            </>
          )}
        </div>
        {!popup && setupNotice}
        <div className="chat-thread" ref={thread} tabIndex={popup ? 0 : undefined} role="log" aria-label="Q&A conversation" aria-live="polite" aria-busy={loading}>
          {loading ? <p>Loading your conversation…</p> : turns.length === 0 && !pendingQuestion ? (
            <div className="chat-bubble bot">{greeting}</div>
          ) : null}
          {turns.map((turn) => (
            <Fragment key={turn.id}>
              <div className="chat-bubble user">{turn.question}</div>
              <div className="chat-bubble bot">
                <div>{turn.answer}</div>
                {!popup && turn.sources?.length > 0 && <details className="qa-sources">
                  <summary>Records and guidance provided to AI</summary>
                  <div>{turn.sources.filter((source) => source.path.startsWith(`/${role}/`)).map((source) => <Link key={source.path} to={source.path}>{source.label}</Link>)}</div>
                </details>}
              </div>
            </Fragment>
          ))}
          {pendingQuestion && (
            <>
              <div className="chat-bubble user">{pendingQuestion}</div>
              <div className="chat-bubble bot qa-pending-reply" role="status">
                <span className="sr-only">Waiting for a reply</span>
                <span className="qa-thinking-dots" aria-hidden="true">
                  {Array.from({ length: 6 }, (_, index) => (
                    <span key={index} style={{ '--dot-index': index }} />
                  ))}
                </span>
              </div>
            </>
          )}
          {popup && setupNotice}
          {popup && inlineError}
        </div>
        {!popup && inlineError}
        <form className="chat-input-row" onSubmit={ask}>
          <input ref={input} aria-label="Your FYP question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={2000} disabled={loading || sending} placeholder="Ask about FYP..." />
          <button
            type="submit"
            className={popup ? 'send-btn-pro qa-send-button' : 'primary-btn'}
            aria-label={popup ? 'Send question' : undefined}
            title={popup ? 'Send question' : undefined}
            disabled={loading || sending || !question.trim()}
          >
            {popup ? <span aria-hidden="true">➤</span> : sending ? 'Asking…' : 'Ask'}
          </button>
        </form>
        {!popup && <p className="qa-disclosure">Answers are AI-generated; verify important details on the linked pages. {role === 'student' ? 'Questions, recent chat and selected FYP records' : 'Questions and recent chat'} are sent to Google Gemini. Avoid sharing sensitive information.</p>}
      </Card>
      {!popup && <Card>
        <SectionTitle title="Suggested questions" />
        <div className="suggestion-list">
          {suggestions.map((item) => <button key={item} disabled={sending || loading || !status?.ready} onClick={() => selectSuggestion(item)}>{item}</button>)}
        </div>
        <p className="qa-disclosure">Your latest 50 exchanges are shown here. The assistant uses recent messages to understand follow-up questions.</p>
      </Card>}
    </>
  );
}
