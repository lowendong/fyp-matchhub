import { matchPath } from 'react-router-dom';

export const appRoutes = [
  { page: 'landing', path: '/', public: true },
  { page: 'login', path: '/login', public: true },

  { page: 'dashboard', path: '/student/dashboard', roles: ['student'] },
  { page: 'browse', path: '/student/projects', roles: ['student'] },
  { page: 'browseProjectDetail', path: '/student/projects/:titleId', roles: ['student'] },
  { page: 'applicationPath', path: '/student/application', roles: ['student'] },
  { page: 'ranking', path: '/student/application/ranking', roles: ['student'] },
  { page: 'proposal', path: '/student/application/proposal', roles: ['student'] },
  { page: 'proposal', path: '/student/application/proposal/supervisors', roles: ['student'] },
  { page: 'proposal', path: '/student/application/proposal/approved-titles', roles: ['student'], proposalView: 'approved' },
  { page: 'proposal', path: '/student/application/proposal/supervisors/:lecturerId', roles: ['student'], proposalView: 'detail' },
  { page: 'proposal', path: '/student/application/proposal/supervisors/:lecturerId/submit', roles: ['student'], proposalView: 'form' },
  { page: 'proposal', path: '/student/application/proposal/approved-titles/:proposalId', roles: ['student'], proposalView: 'approved-detail' },
  { page: 'profile', path: '/student/profile', roles: ['student'] },
  { page: 'status', path: '/student/status', roles: ['student'] },
  { page: 'ownProposalStatusDetail', path: '/student/status/proposals/:proposalId', roles: ['student'] },
  { page: 'rankedTitleStatusDetail', path: '/student/status/titles/:titleId', roles: ['student'] },
  { page: 'studentCollaborator', path: '/student/collaborator', roles: ['student'] },
  { page: 'coordinatorCollaborators', path: '/coordinator/collaborators', roles: ['coordinator'] },
  { page: 'collaboratorProposals', path: '/lecturer/collaboration', roles: ['lecturer'] },
  { page: 'academicProject', path: '/student/academic-project', roles: ['student'] },
  { page: 'template', path: '/student/template', roles: ['student'] },

  { page: 'lecturerDashboard', path: '/lecturer/dashboard', roles: ['lecturer'] },
  { page: 'lecturerProjects', path: '/lecturer/projects', roles: ['lecturer'] },
  { page: 'lecturerApplicants', path: '/lecturer/student-titles', roles: ['lecturer'] },
  { page: 'lecturerApplicants', path: '/lecturer/student-titles/:proposalId', roles: ['lecturer'] },
  { page: 'lecturerApplicants', path: '/lecturer/student-titles/:proposalId/matches/:category', roles: ['lecturer'] },
  { page: 'lecturerApplicants', path: '/lecturer/student-titles/:proposalId/matches/:category/:topicKey', roles: ['lecturer'] },
  { page: 'lecturerProfile', path: '/lecturer/profile', roles: ['lecturer'] },
  { page: 'lecturerAcademicProject', path: '/lecturer/academic-project/submissions', roles: ['lecturer'] },
  {
    page: 'lecturerEvaluation',
    path: '/lecturer/academic-project/evaluations/:submissionId',
    roles: ['lecturer'],
  },
  { page: 'template', path: '/lecturer/template', roles: ['lecturer'] },

  { page: 'coordinatorDashboard', path: '/coordinator/dashboard', roles: ['coordinator'] },
  { page: 'coordinatorProfile', path: '/coordinator/profile', roles: ['coordinator'] },
  { page: 'titleReview', path: '/coordinator/title-review', roles: ['coordinator'] },
  { page: 'titleReview', path: '/coordinator/title-review/titles/:titleId', roles: ['coordinator'] },
  { page: 'deadlines', path: '/coordinator/deadlines', roles: ['coordinator'] },
  { page: 'coordinatorFiles', path: '/coordinator/files', roles: ['coordinator'] },
  { page: 'coordinatorAnnouncements', path: '/coordinator/announcements', roles: ['coordinator'] },
  { page: 'panelAssignment', path: '/coordinator/panels', roles: ['coordinator'] },

  { page: 'collaboratorDashboard', path: '/collaborator/dashboard', roles: ['collaborator'] },
  { page: 'collaboratorProposals', path: '/collaborator/progress', roles: ['collaborator'] },
  { page: 'collaboratorProposals', path: '/collaborator/progress/projects/:projectId', roles: ['collaborator'] },
  { page: 'collaboratorProfile', path: '/collaborator/profile', roles: ['collaborator'] },
  { page: 'template', path: '/collaborator/template', roles: ['collaborator'] },

  { page: 'adminDashboard', path: '/admin/dashboard', roles: ['admin'] },
  { page: 'users', path: '/admin/users', roles: ['admin'] },
  { page: 'records', path: '/admin/records', roles: ['admin'] },

  ...['student', 'lecturer', 'coordinator', 'collaborator', 'admin'].flatMap((role) => [
    { page: 'messages', path: `/${role}/messages`, roles: [role] },
    { page: 'chatbot', path: `/${role}/chatbot`, roles: [role] },
  ]),
];

export const defaultPathByRole = {
  student: '/student/dashboard',
  lecturer: '/lecturer/dashboard',
  coordinator: '/coordinator/dashboard',
  collaborator: '/collaborator/progress',
  admin: '/admin/dashboard',
};

export function getDefaultPath(role) {
  return defaultPathByRole[role] || defaultPathByRole.student;
}

export function resolveAppRoute(pathname) {
  for (const route of appRoutes) {
    const match = matchPath({ path: route.path, end: true }, pathname);
    if (match) return { ...route, params: match.params };
  }
  return null;
}

export function getPagePath(page, role, params = {}) {
  const route = appRoutes.find((candidate) => (
    candidate.page === page
    && (!candidate.roles || candidate.roles.includes(role))
  ));
  if (!route) return getDefaultPath(role);

  return route.path.replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
    const value = params[key];
    return value === undefined || value === null ? '' : encodeURIComponent(String(value));
  });
}
