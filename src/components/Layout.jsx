import { useEffect, useRef, useState } from 'react';
import { roles } from '../data/mockData.js';
import { canUseChatbot, FloatingChatbot } from '../pages/ChatbotPage.jsx';
import { messageApi } from '../services/api.js';
import { Avatar } from './UI.jsx';

const navItems = {
  student: [
    ['dashboard', 'Dashboard'],
    ['browse', 'Projects'],
    ['applicationPath', 'Application'],
    ['status', 'Status'],
    ['studentCollaborator', 'Collaborator'],
    ['academicProject', 'Submission'],
    ['template', 'Template'],
    ['messages', 'Messages'],
  ],
  lecturer: [
    ['lecturerDashboard', 'Dashboard'],
    ['lecturerProjects', 'FYP Project'],
    ['lecturerApplicants', 'Student Title'],
    ['lecturerAcademicProject', 'Evaluation'],
    ['collaboratorProposals', 'Collaboration'],
    ['template', 'Template'],
    ['messages', 'Messages'],
  ],
  coordinator: [
    ['coordinatorDashboard', 'Dashboard'],
    ['titleReview', 'Title Review'],
    ['deadlines', 'Deadlines'],
    ['coordinatorFiles', 'Files Upload'],
    ['coordinatorAnnouncements', 'Announcements'],
    ['panelAssignment', 'Panels'],
    ['coordinatorCollaborators', 'Collaborators'],
    ['messages', 'Messages'],
  ],
  collaborator: [
    ['collaboratorProposals', 'Progress Tracking'],
    ['template', 'Template'],
    ['messages', 'Messages'],
  ],
  admin: [
    ['adminDashboard', 'Dashboard'],
    ['users', 'Users'],
    ['records', 'Records'],
    ['messages', 'Messages'],
  ],
};

const defaultPageByRole = {
  student: 'dashboard',
  lecturer: 'lecturerDashboard',
  coordinator: 'coordinatorDashboard',
  collaborator: 'collaboratorProposals',
  admin: 'adminDashboard',
};

export function getDefaultPage(role) {
  return defaultPageByRole[role] || 'dashboard';
}

export default function Layout({ children, activeRole, setActiveRole, currentUser, currentPage, setCurrentPage, onLogout }) {
  const menu = navItems[activeRole] || navItems.student;
  const roleLabel = roles.find((role) => role.id === activeRole)?.label || 'Student';
  const displayName = currentUser ? `${currentUser.first_name} ${currentUser.last_name}` : 'Low En Dong';
  const navDragState = useRef({ isDragging: false, startX: 0, scrollLeft: 0, moved: false });
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);

  useEffect(() => {
    if (!currentUser) {
      setUnreadMessageCount(0);
      return undefined;
    }

    let cancelled = false;
    async function loadUnreadCount() {
      try {
        const data = await messageApi.getUnreadCount();
        if (!cancelled) setUnreadMessageCount(Number(data?.unread_count) || 0);
      } catch {
        if (!cancelled) setUnreadMessageCount(0);
      }
    }

    loadUnreadCount();
    const intervalId = window.setInterval(loadUnreadCount, 5000);
    window.addEventListener('messagesChanged', loadUnreadCount);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('messagesChanged', loadUnreadCount);
    };
  }, [currentUser?.id]);

  function openProfile() {
    if (activeRole === 'student') {
      setCurrentPage('profile');
      return;
    }
    if (activeRole === 'lecturer') {
      setCurrentPage('lecturerProfile');
      return;
    }
    if (activeRole === 'coordinator') {
      setCurrentPage('coordinatorProfile');
      return;
    }
    if (activeRole === 'collaborator') {
      setCurrentPage('collaboratorProfile');
    }
  }

  function logout() {
    if (onLogout) {
      onLogout();
      return;
    }
    setActiveRole('student');
    setCurrentPage('login');
  }

  function scrollNavWithMouse(event) {
    const nav = event.currentTarget;
    if (nav.scrollWidth <= nav.clientWidth) return;
    const scrollAmount = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!scrollAmount) return;
    nav.scrollLeft += scrollAmount;
    event.preventDefault();
  }

  function startNavDrag(event) {
    const nav = event.currentTarget;
    if (nav.scrollWidth <= nav.clientWidth) return;
    navDragState.current = {
      isDragging: true,
      startX: event.clientX,
      scrollLeft: nav.scrollLeft,
      moved: false,
    };
    nav.classList.add('is-dragging');
  }

  function onNavDrag(event) {
    const nav = event.currentTarget;
    const dragState = navDragState.current;
    if (!dragState.isDragging) return;
    const delta = event.clientX - dragState.startX;
    if (Math.abs(delta) > 3) {
      dragState.moved = true;
    }
    nav.scrollLeft = dragState.scrollLeft - delta;
    event.preventDefault();
  }

  function stopNavDrag(event) {
    navDragState.current.isDragging = false;
    event.currentTarget.classList.remove('is-dragging');
  }

  function cancelDraggedNavClick(event) {
    if (!navDragState.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    navDragState.current.moved = false;
  }

  return (
    <div className="app-shell top-nav-layout">
      <header className="portal-topbar">
        <div className="portal-nav-inner">
          <button className="portal-brand" onClick={() => setCurrentPage(getDefaultPage(activeRole))}>
            <img className="portal-logo" src="/images/um-crest.png" alt="Universiti Malaya crest" />
            <div>
              <strong>Universiti Malaya</strong>
              <span>FYP MatchHub</span>
            </div>
          </button>

          <nav
            className="portal-nav"
            aria-label="Main navigation"
            onWheel={scrollNavWithMouse}
            onMouseDown={startNavDrag}
            onMouseMove={onNavDrag}
            onMouseUp={stopNavDrag}
            onMouseLeave={stopNavDrag}
            onClickCapture={cancelDraggedNavClick}
          >
            {menu.map(([key, label]) => {
              const isActive = currentPage === key
                || (key === 'browse' && currentPage === 'browseProjectDetail')
                || (key === 'applicationPath' && ['applicationPath', 'ranking', 'proposal'].includes(currentPage))
                || (key === 'status' && ['ownProposalStatusDetail', 'rankedTitleStatusDetail'].includes(currentPage))
                || (key === 'lecturerAcademicProject' && currentPage === 'lecturerEvaluation');
              const isMessages = key === 'messages';
              return (
                <button
                  key={key}
                  className={`${isActive ? 'portal-nav-item active' : 'portal-nav-item'}${isMessages && unreadMessageCount > 0 ? ' has-message-dot' : ''}`}
                  onClick={() => setCurrentPage(key)}
                >
                  <span>{label}</span>
                  {isMessages && unreadMessageCount > 0 && (
                    <span
                      className="message-nav-dot"
                      aria-label={`${unreadMessageCount} unread messages`}
                      title={`${unreadMessageCount} unread messages`}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="portal-user-area">
            <button
              type="button"
              className="user-chip compact-user-chip profile-chip-button"
              onClick={openProfile}
              title={['student', 'lecturer', 'coordinator', 'collaborator'].includes(activeRole) ? 'Open profile' : roleLabel}
            >
              <Avatar name={displayName} imageUrl={currentUser?.profile_picture_url} />
              <div>
                <strong>{displayName}</strong>
                <span>{roleLabel}</span>
              </div>
            </button>
            <button type="button" className="logout-btn" onClick={logout} title="Log out" aria-label="Log out">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10" />
                <path d="M14 8l4 4-4 4" />
                <path d="M9 12h9" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="main-area top-nav-main">
        <div className="content-area portal-content-area">{children}</div>
      </main>

      {canUseChatbot(currentUser?.role) && currentPage !== 'chatbot' && (
        <FloatingChatbot key={`${currentUser.role}:${currentUser.id}`} role={currentUser.role} />
      )}
    </div>
  );
}
