import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import AuthPages from './pages/AuthPages.jsx';
import {
  ApplicationStatus,
  OwnProposalStatusDetail,
  BrowseProjects,
  ProfileDocuments,
  ProposalPage,
  RankingPage,
  ApplicationPathwayPage,
  StudentDashboard,
  AcademicProjectPage,
  TemplatePage,
} from './pages/StudentPages.jsx';
import {
  LecturerApplicants,
  LecturerDashboard,
  LecturerProjects,
  LecturerProfile,
  LecturerAcademicProjectPage,
  LecturerEvaluationPage,
} from './pages/LecturerPages.jsx';
import {
  AdminDashboard,
  CoordinatorDashboard,
  CoordinatorFilesPage,
  CoordinatorAnnouncementsPage,
  DeadlinePage,
  PanelAssignmentPage,
  RecordsPage,
  TitleReviewPage,
  UserAccountsPage,
} from './pages/CoordinatorPages.jsx';
import { CollaboratorProfile, CollaboratorProposals } from './pages/CollaboratorPages.jsx';
import { StudentCollaboratorPage, LecturerCollaboratorsPage, CoordinatorCollaboratorsPage } from './pages/CollaboratorRequestPages.jsx';
import { ChatbotPage, MessagesPage, NotFoundPage } from './pages/CommonPages.jsx';
import { authApi, authStorage } from './services/api.js';
import { getDefaultPath, getPagePath, resolveAppRoute } from './routes.js';

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const savedUser = authStorage.getUser();
  const savedRole = savedUser?.role || localStorage.getItem('fypAuthRole') || 'student';
  const [activeRole, setActiveRole] = useState(savedRole);
  const [currentUser, setCurrentUser] = useState(savedUser);
  const [selectedPathway, setSelectedPathway] = useState(() => localStorage.getItem('selectedFypPathway') || '');
  const currentRoute = resolveAppRoute(location.pathname);
  const currentPage = currentRoute?.page || 'notFound';
  const routeParams = currentRoute?.params || {};

  const setCurrentPage = useCallback((page, params = {}, options = {}) => {
    const role = options.role || currentUser?.role || activeRole;
    navigate(getPagePath(page, role, params), {
      replace: Boolean(options.replace),
      state: options.state,
    });
  }, [activeRole, currentUser?.role, navigate]);

  useEffect(() => {
    function refreshUserFromStorage() {
      const latestUser = authStorage.getUser();
      setCurrentUser(latestUser);
      if (latestUser?.role) setActiveRole(latestUser.role);
    }

    window.addEventListener('fypUserUpdated', refreshUserFromStorage);
    return () => window.removeEventListener('fypUserUpdated', refreshUserFromStorage);
  }, []);

  useEffect(() => {
    const token = authStorage.getToken();
    if (!token) return;

    let cancelled = false;
    authApi.me()
      .then((user) => {
        if (!cancelled && authStorage.getToken() === token) authStorage.updateUser(user);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const hasToken = Boolean(authStorage.getToken());
    const role = currentUser?.role || activeRole;

    if (!hasToken) {
      if (!currentRoute?.public || currentPage === 'landing') {
        navigate('/login', { replace: true });
      }
      return;
    }

    if (currentRoute?.public) {
      navigate(getDefaultPath(role), { replace: true });
      return;
    }

    if (currentRoute?.roles && !currentRoute.roles.includes(role)) {
      navigate(getDefaultPath(role), { replace: true });
    }
  }, [activeRole, currentPage, currentRoute?.public, currentRoute?.path, currentUser?.role, navigate]);

  function confirmPathway(pathway) {
    localStorage.setItem('selectedFypPathway', pathway);
    setSelectedPathway(pathway);
  }

  function handleAuthSuccess(user) {
    setCurrentUser(user);
    setActiveRole(user.role);
    navigate(getDefaultPath(user.role), { replace: true });
  }

  function handleLogout() {
    authStorage.clearSession();
    setCurrentUser(null);
    setActiveRole('student');
    navigate('/login', { replace: true });
  }

  const pageProps = {
    setCurrentPage,
    setActiveRole,
    activeRole,
    currentUser,
    routeParams,
    proposalView: currentRoute?.proposalView || 'list',
    selectedPathway,
    confirmPathway,
    onAuthSuccess: handleAuthSuccess,
  };

  function renderPage() {
    switch (currentPage) {
      case 'landing':
      case 'login':
        return <AuthPages {...pageProps} />;
      case 'dashboard':
        return <StudentDashboard key={currentUser?.id} {...pageProps} />;
      case 'browse':
        return <BrowseProjects {...pageProps} />;
      case 'browseProjectDetail':
        return <BrowseProjects key={`${currentUser?.id}:${routeParams.titleId}`} {...pageProps} />;
      case 'rankedTitleStatusDetail':
        return <BrowseProjects key={`${currentUser?.id}:${routeParams.titleId}`} {...pageProps} detailBackPage="status" />;
      case 'applicationPath':
        return <ApplicationPathwayPage {...pageProps} />;
      case 'ranking':
        return <RankingPage {...pageProps} />;
      case 'profile':
        return <ProfileDocuments {...pageProps} />;
      case 'proposal':
        return <ProposalPage {...pageProps} />;
      case 'status':
        return <ApplicationStatus {...pageProps} />;
      case 'ownProposalStatusDetail':
        return <OwnProposalStatusDetail key={`${currentUser?.id}:${routeParams.proposalId}`} {...pageProps} />;
      case 'academicProject':
        return <AcademicProjectPage key={currentUser?.id} />;
      case 'template':
        return <TemplatePage {...pageProps} />;
      case 'lecturerDashboard':
        return <LecturerDashboard {...pageProps} />;
      case 'lecturerProjects':
        return <LecturerProjects {...pageProps} />;
      case 'lecturerApplicants':
        return <LecturerApplicants {...pageProps} />;
      case 'lecturerProfile':
        return <LecturerProfile {...pageProps} />;
      case 'coordinatorProfile':
        return <LecturerProfile {...pageProps} profileRole="coordinator" />;
      case 'lecturerAcademicProject':
        return <LecturerAcademicProjectPage {...pageProps} />;
      case 'lecturerEvaluation':
        return <LecturerEvaluationPage {...pageProps} />;
      case 'coordinatorDashboard':
        return <CoordinatorDashboard {...pageProps} />;
      case 'titleReview':
        return <TitleReviewPage {...pageProps} />;
      case 'deadlines':
        return <DeadlinePage {...pageProps} />;
      case 'coordinatorFiles':
        return <CoordinatorFilesPage {...pageProps} />;
      case 'coordinatorAnnouncements':
        return <CoordinatorAnnouncementsPage {...pageProps} />;
      case 'panelAssignment':
        return <PanelAssignmentPage {...pageProps} />;
      case 'users':
        return <UserAccountsPage {...pageProps} />;
      case 'adminDashboard':
        return <AdminDashboard {...pageProps} />;
      case 'records':
        return <RecordsPage {...pageProps} />;
      case 'collaboratorDashboard':
      case 'collaboratorProposals':
        return (currentUser?.role || activeRole) === 'lecturer'
          ? <LecturerCollaboratorsPage currentUser={currentUser} />
          : <CollaboratorProposals {...pageProps} />;
      case 'studentCollaborator':
        return <StudentCollaboratorPage />;
      case 'coordinatorCollaborators':
        return <CoordinatorCollaboratorsPage />;
      case 'collaboratorProfile':
        return <CollaboratorProfile {...pageProps} />;
      case 'messages':
        return <MessagesPage {...pageProps} />;
      case 'chatbot':
        return <ChatbotPage {...pageProps} />;
      default:
        return <NotFoundPage setCurrentPage={() => navigate(getDefaultPath(currentUser?.role || activeRole))} />;
    }
  }

  if (currentRoute?.public) return renderPage();

  return (
    <Layout
      activeRole={activeRole}
      setActiveRole={setActiveRole}
      currentUser={currentUser}
      currentPage={currentPage}
      setCurrentPage={setCurrentPage}
      onLogout={handleLogout}
    >
      {renderPage()}
    </Layout>
  );
}
