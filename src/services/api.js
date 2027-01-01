import { changePageData, forgetPageData, readPageData } from './pageData.js';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api';

export function getApiAssetUrl(value) {
  if (!value) return '';
  if (/^(?:https?:|data:|blob:)/i.test(value)) return value;
  return `${API_BASE_URL.replace(/\/$/, '')}/${String(value).replace(/^\/+/, '')}`;
}

export const authStorage = {
  saveSession({ access_token, user }) {
    forgetPageData();
    sessionStorage.setItem('fypAuthToken', access_token);
    sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
    sessionStorage.setItem('fypAuthRole', user.role);

    // clear old localStorage data to avoid old role conflict
    localStorage.removeItem('fypAuthToken');
    localStorage.removeItem('fypAuthUser');
    localStorage.removeItem('fypAuthRole');
  },

  getToken() {
    return sessionStorage.getItem('fypAuthToken');
  },

  getUser() {
    try {
      return JSON.parse(sessionStorage.getItem('fypAuthUser') || 'null');
    } catch {
      return null;
    }
  },

  updateUser(userOrChanges) {
    const currentUser = this.getUser() || {};
    const nextUser = { ...currentUser, ...userOrChanges };
    sessionStorage.setItem('fypAuthUser', JSON.stringify(nextUser));
    if (nextUser.role) sessionStorage.setItem('fypAuthRole', nextUser.role);
    window.dispatchEvent(new Event('fypUserUpdated'));
    return nextUser;
  },

  clearSession() {
    forgetPageData();
    sessionStorage.removeItem('fypAuthToken');
    sessionStorage.removeItem('fypAuthUser');
    sessionStorage.removeItem('fypAuthRole');

    localStorage.removeItem('fypAuthToken');
    localStorage.removeItem('fypAuthUser');
    localStorage.removeItem('fypAuthRole');
    window.dispatchEvent(new Event('fypUserUpdated'));
  },
};

function clearRejectedSession(response, token) {
  if (response.status === 401 && token && authStorage.getToken() === token) {
    authStorage.clearSession();
  }
}

function getApiErrorMessage(data) {
  if (!data) {
    return 'Request failed. Please try again.';
  }

  if (Array.isArray(data.detail)) {
    const titleError = data.detail.find((item) =>
      item.loc?.includes('title')
    );

    if (titleError) {
      if (titleError.type === 'string_too_short') {
        return 'Please enter a project title.';
      }

      return titleError.msg || 'Please enter a valid project title.';
    }

    const passwordError = data.detail.find((item) =>
      item.loc?.includes('password')
    );

    if (passwordError) {
      return 'Password must be at least 8 characters.';
    }

    const confirmPasswordError = data.detail.find((item) =>
      item.loc?.includes('confirm_password')
    );

    if (confirmPasswordError) {
      return 'Please confirm your password.';
    }

    const emailError = data.detail.find((item) =>
      item.loc?.includes('email')
    );

    if (emailError) {
      return 'Please enter a valid email address.';
    }

    const policyError = data.detail.find((item) => item.type === 'value_error'
      || item.loc?.some((field) => ['activity_id', 'opens_at', 'closes_at', 'academic_period_id'].includes(field)));
    if (policyError?.msg) return policyError.msg.replace(/^Value error, /, '');

    return 'Please fill in all required information.';
  }

  if (typeof data.detail === 'string') {
    return data.detail;
  }

  if (typeof data.detail === 'object') {
    return 'Please fill in all required information.';
  }

  if (data.message) {
    return data.message;
  }

  return 'Request failed. Please try again.';
}

async function sendRequest(path, options) {
  const token = authStorage.getToken();

  const headers = {
    ...(options.isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });
  clearRejectedSession(response, token);

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(getApiErrorMessage(data));
    error.status = response.status;
    error.detail = data.detail;
    error.issues = data.issues || data.detail?.issues || [];
    throw error;
  }

  return data;
}

function request(path, options = {}) {
  const send = () => sendRequest(path, options);
  return !options.method || options.method === 'GET'
    ? readPageData(path, authStorage.getToken(), send)
    : changePageData(path, send);
}

// This is for opening uploaded file content.
// It returns file blob, not JSON.
async function requestFile(path, { signal, cache } = {}) {
  const token = authStorage.getToken();

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    signal,
    cache,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  clearRejectedSession(response, token);

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail || data.message || 'Failed to open document.');
  }

  return response.blob();
}

export const chatbotApi = {
  status: () => request('/chatbot/status'),
  history: () => request('/chatbot/history'),
  ask: (question) => request('/chatbot/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
  }),
};

export const authApi = {
  requestCollaboratorCode(email) {
    return request('/auth/collaborator-registration-code', { method: 'POST', body: JSON.stringify({ email }) });
  },
  login(payload) {
    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  register(payload) {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  requestPasswordReset(email) {
    return request('/auth/request-password-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(payload) {
    return request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me() {
    return request('/auth/me');
  },

  getProfilePicture(path, signal) {
    return requestFile(path, { signal, cache: 'no-store' });
  },

  logout() {
    authStorage.clearSession();
  },
};

export const suitabilityApi = {
  getMyProjectSuitability({ summaryLimit } = {}) {
    const query = summaryLimit ? `?summary_limit=${summaryLimit}` : '';
    return request(`/suitability/student/projects${query}`, { cache: 'no-store' });
  },

  getMySingleProjectSuitability(projectId) {
    return request(`/suitability/student/projects/${projectId}`);
  },
};

export const topicReviewApi = {
  getReview() { return request('/topic-review/coordinator'); },
  getSubmittedTitle(id) { return request(`/topic-review/coordinator/proposals/${encodeURIComponent(id)}`); },
  deleteApprovedTitle(id) { return request(`/topic-review/coordinator/proposals/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
  getPublished(key) { return request(`/topic-review/published/${encodeURIComponent(key)}`); },
  reviewProposal(key, payload) { return request(`/topic-review/coordinator/proposals/${encodeURIComponent(key)}`, { method: 'POST', body: JSON.stringify(payload) }); },
};

export const applicationApi = {
  getApplicationState() {
    return request('/applications/student/application-state', { cache: 'no-store' });
  },

  getMyRankings(applicationRound) {
    return request(`/applications/student/rankings${applicationRound ? `?application_round=${applicationRound}` : ''}`);
  },

  getMyRankingDraft(applicationRound) {
    return request(`/applications/student/ranking-draft?application_round=${applicationRound}`, { cache: 'no-store' });
  },

  saveMyRankingDraft(titleIds, applicationRound) {
    return request('/applications/student/ranking-draft', {
      method: 'PUT',
      body: JSON.stringify({ title_ids: titleIds, application_round: applicationRound }),
    });
  },

  submitMyRankings(rankedTitleIds, applicationRound) {
    return request('/applications/student/rankings', {
      method: 'POST',
      body: JSON.stringify({
        ranked_title_ids: rankedTitleIds,
        application_round: applicationRound,
      }),
    });
  },

  deleteMyRankings(applicationRound) {
    return request(`/applications/student/rankings${applicationRound ? `?application_round=${applicationRound}` : ''}`, {
      method: 'DELETE',
    });
  },

  getLecturerTitleApplicants(titleId) {
    return request(`/applications/lecturer/titles/${titleId}/applicants`);
  },

  approveRankedTitleStudent(titleId, studentId, applicationRound = 1) {
    return request(`/applications/lecturer/titles/${titleId}/allocations/${studentId}?application_round=${applicationRound}`, {
      method: 'POST',
    });
  },

  removeRankedTitleStudent(titleId, studentId, applicationRound = 1, allocationId) {
    return request(`/applications/lecturer/titles/${titleId}/allocations/${studentId}?application_round=${applicationRound}${allocationId ? `&allocation_id=${allocationId}` : ''}`, {
      method: 'DELETE',
    });
  },

  rejectRankedTitleStudent(titleId, studentId, applicationRound = 1) {
    return request(`/applications/lecturer/titles/${titleId}/applicants/${studentId}/reject?application_round=${applicationRound}`, {
      method: 'POST',
    });
  },

  viewApplicantDocument(titleId, studentId, documentId) {
    return requestFile(
      `/applications/lecturer/titles/${titleId}/applicants/${studentId}/documents/${documentId}/view`
    );
  },

  previewApplicantDocument(titleId, studentId, documentId) {
    return requestFile(
      `/applications/lecturer/titles/${titleId}/applicants/${studentId}/documents/${documentId}/thumbnail`
    );
  },

  getProposalLecturers() {
    return request('/applications/student/own-proposals/lecturers');
  },

  getMyOwnProposals(applicationRound) {
    return request(`/applications/student/own-proposals${applicationRound ? `?application_round=${applicationRound}` : ''}`);
  },

  getApprovedOwnProposals() {
    return request('/applications/student/own-proposals/approved');
  },

  submitMyOwnProposal(payload) {
    return request('/applications/student/own-proposals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLecturerOwnProposals() {
    return request('/applications/lecturer/own-proposals');
  },

  getOwnProposalQuota() {
    return request('/applications/lecturer/own-proposals/quota');
  },

  updateOwnProposalQuota(proposalQuota) {
    return request('/applications/lecturer/own-proposals/quota', {
      method: 'PUT',
      body: JSON.stringify({ proposal_quota: proposalQuota }),
    });
  },

  removeOwnProposalApproval(proposalId, allocationId) {
    return request(`/applications/lecturer/own-proposals/${proposalId}/allocation?allocation_id=${allocationId ?? 0}`, {
      method: 'DELETE',
    });
  },

  withdrawMyOwnProposal(proposalId) {
    return request(`/applications/student/own-proposals/${proposalId}/withdraw`, { method: 'POST' });
  },

  viewOwnProposalDocument(proposalId, documentId) {
    return requestFile(`/applications/lecturer/own-proposals/${proposalId}/documents/${documentId}/view`);
  },

  previewOwnProposalDocument(proposalId, documentId) {
    return requestFile(`/applications/lecturer/own-proposals/${proposalId}/documents/${documentId}/thumbnail`);
  },

  reviewOwnProposal(proposalId, payload) {
    return request(`/applications/lecturer/own-proposals/${proposalId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};

const STUDENT_TITLE_CACHE_MS = 30_000;
let recentStudentTitle;

function getRecentStudentTitle(titleId) {
  const entry = recentStudentTitle;
  if (entry?.titleId === String(titleId) && entry.token === authStorage.getToken() && Date.now() < entry.expiresAt) {
    return entry;
  }
  return null;
}

export const fypTitleApi = {
  createLecturerTitle(payload) {
    return request('/fyp-titles/lecturer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },


  

  getMyLecturerTitles() {
    return request('/fyp-titles/lecturer/mine');
  },

  updateLecturerTitle(titleId, payload) {
    return request(`/fyp-titles/lecturer/${titleId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  returnLecturerTitleToDraft(titleId) {
    return request(`/fyp-titles/lecturer/${titleId}/return-to-draft`, { method: 'PATCH' });
  },

  deleteLecturerTitle(titleId) {
  return request(`/fyp-titles/lecturer/${titleId}`, {
    method: 'DELETE',
  });
},

  getSubmittedTitles() {
    return request('/fyp-titles/coordinator/submitted');
  },

  approveTitle(titleId) {
    return request(`/fyp-titles/coordinator/${titleId}/approve`, {
      method: 'POST',
    });
  },

  rejectTitle(titleId, rejectionReason = '') {
    return request(`/fyp-titles/coordinator/${titleId}/reject`, {
      method: 'POST',
      body: JSON.stringify({
        rejection_reason: rejectionReason,
      }),
    });
  },

  getApprovedTitlesForStudent() {
    return request('/fyp-titles/student/approved', { cache: 'no-store' });
  },

  getStudentTitleDetails(titleId) {
    const cached = getRecentStudentTitle(titleId);
    if (cached) return cached.promise;

    const entry = { titleId: String(titleId), token: authStorage.getToken(), expiresAt: Date.now() + STUDENT_TITLE_CACHE_MS };
    entry.promise = request(`/fyp-titles/student/titles/${encodeURIComponent(titleId)}`)
      .then((title) => {
        entry.title = title;
        return title;
      })
      .catch((error) => {
        if (recentStudentTitle === entry) recentStudentTitle = undefined;
        throw error;
      });
    recentStudentTitle = entry;
    return entry.promise;
  },

  getCachedStudentTitleDetails(titleId) {
    return getRecentStudentTitle(titleId)?.title;
  },

  viewApplicantDocument(titleId, studentId, documentId) {
  return requestFile(`/applications/lecturer/titles/${titleId}/applicants/${studentId}/documents/${documentId}/view`);
},

};

export const panelApi = {
  getStudentProject() {
    return request('/panels/student/project');
  },

  getCoordinatorAssignments() {
    return request('/panels/coordinator/assignments');
  },

  generateAll(randomSeed = null, mode = 'missing', assignmentIds = null) {
    return request('/panels/coordinator/generate', {
      method: 'POST',
      body: JSON.stringify({
        mode,
        ...(randomSeed == null ? {} : { random_seed: randomSeed }),
        ...(assignmentIds == null ? {} : { assignment_ids: assignmentIds }),
      }),
    });
  },

  updateAssignment(assignmentId, panelOneUserId, panelTwoUserId) {
    return request(`/panels/coordinator/assignments/${assignmentId}`, {
      method: 'PUT',
      body: JSON.stringify({
        panel_one_user_id: panelOneUserId,
        panel_two_user_id: panelTwoUserId,
      }),
    });
  },

  validateAll(assignments = []) {
    return request('/panels/coordinator/validate', {
      method: 'POST',
      body: JSON.stringify({ assignments }),
    });
  },

  publishAll(assignmentIds = null, expectedAssignments = null) {
    return request('/panels/coordinator/publish', {
      method: 'POST',
      body: JSON.stringify({
        ...(assignmentIds == null ? {} : { assignment_ids: assignmentIds }),
        ...(expectedAssignments == null ? {} : { expected_assignments: expectedAssignments }),
      }),
    });
  },

  updateLecturerSetting(lecturerUserId, settings) {
    return request(`/panels/coordinator/lecturers/${lecturerUserId}`, {
      method: 'PATCH',
      body: JSON.stringify(settings),
    });
  },

  createConflict(conflict) {
    return request('/panels/coordinator/conflicts', {
      method: 'POST',
      body: JSON.stringify(conflict),
    });
  },

  deleteConflict(conflictId) {
    return request(`/panels/coordinator/conflicts/${conflictId}`, { method: 'DELETE' });
  },

  getMine() {
    return request('/panels/me');
  },
};

export const academicProjectApi = {
  getStudentSubmissions(projectPhase = 1) {
    const query = projectPhase === 1 ? '' : `?project_phase=${projectPhase}`;
    return request(`/academic-project/student/submissions${query}`);
  },

  saveStudentSubmission(submissionType, linkUrl, projectPhase = 1) {
    const query = projectPhase === 1 ? '' : `?project_phase=${projectPhase}`;
    return request(`/academic-project/student/submissions/${submissionType}${query}`, {
      method: 'PUT',
      body: JSON.stringify({ link_url: linkUrl }),
    });
  },

  getLecturerSubmissions() {
    return request('/academic-project/lecturer/submissions');
  },

  saveEvaluationDraft(submissionId, payload) {
    return request(`/academic-project/lecturer/submissions/${submissionId}/evaluation`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  publishEvaluation(submissionId, payload) {
    return request(`/academic-project/lecturer/submissions/${submissionId}/evaluation/publish`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const collaboratorProgressApi = {
  getMyProjects() {
    return request('/collaborator/progress');
  },
  getProjectDetails(projectId) {
    return request(`/collaborator/progress/${encodeURIComponent(projectId)}`);
  },
};

export const collaboratorRequestApi = {
  getMine() { return request('/collaborator-requests/student'); },
  getSupervisedCollaborators() { return request('/collaborator-requests/lecturer'); },
  submit(payload) { return request('/collaborator-requests/student', { method: 'PUT', body: JSON.stringify(payload) }); },
  list() { return request('/collaborator-requests/coordinator'); },
  getRequestProject(id) { return request(`/collaborator-requests/coordinator/${encodeURIComponent(id)}/project`); },
  review(requestRow, decision) {
    return request(`/collaborator-requests/coordinator/${encodeURIComponent(requestRow.id)}`, {
      method: 'PATCH', body: JSON.stringify({ decision, expected_status: requestRow.status, expected_submitted_at: requestRow.submitted_at }),
    });
  },
  approveAll(requests) {
    return request('/collaborator-requests/coordinator/approve-all', { method: 'POST', body: JSON.stringify({ requests }) });
  },
};


function createStaffProfileApi(role) {
  const profilePath = `/${role}/me/profile`;
  return {
    getMyProfile() {
      return request(profilePath);
    },

    updateMyProfile(payload) {
      return request(profilePath, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },

    uploadProfilePicture(file) {
      const formData = new FormData();
      formData.append('file', file);

      return request(`${profilePath}/picture`, {
        method: 'POST',
        body: formData,
        isFormData: true,
      });
    },

    deleteProfilePicture() {
      return request(`${profilePath}/picture`, {
        method: 'DELETE',
      });
    },
  };
}

export const lecturerProfileApi = createStaffProfileApi('lecturer');
export const coordinatorProfileApi = createStaffProfileApi('coordinator');
export const collaboratorProfileApi = createStaffProfileApi('collaborator');

export const studentProfileApi = {
  getMyProfile() {
    return request('/student/me/profile', {
      cache: 'no-store',
      method: 'GET',
    });
  },

  updateMyProfile(payload) {
    return request('/student/me/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  uploadProfilePicture(file) {
    const formData = new FormData();
    formData.append('file', file);

    return request('/student/me/profile-picture', {
      method: 'POST',
      body: formData,
      isFormData: true,
    });
  },

  deleteProfilePicture() {
    return request('/student/me/profile-picture', {
      method: 'DELETE',
    });
  },

  getMyDocuments() {
    return request('/student/me/documents', {
      method: 'GET',
    });
  },

  uploadDocument(documentType, file) {
    const formData = new FormData();
    formData.append('document_type', documentType);
    formData.append('file', file);

    return request('/student/me/documents/extract', {
      method: 'POST',
      body: formData,
      isFormData: true,
    });
  },

  deleteMyDocument(documentId) {
    return request(`/student/me/documents/${documentId}`, {
      method: 'DELETE',
    });
  },

  viewDocument(documentId) {
    return requestFile(`/student/me/documents/${documentId}/view`);
  },
};

export const templateFileApi = {
  list() {
    return request('/template-files');
  },

  upload(title, visibility, file) {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('visibility', visibility);
    formData.append('file', file);

    return request('/template-files', {
      method: 'POST',
      body: formData,
      isFormData: true,
    });
  },

  download(fileId) {
    return requestFile(`/template-files/${fileId}/download`);
  },

  view(fileId) {
    return requestFile(`/template-files/${fileId}/view`);
  },

  delete(fileId) {
    return request(`/template-files/${fileId}`, { method: 'DELETE' });
  },
};

export const announcementApi = {
  listForCoordinator() {
    return request('/announcements/coordinator');
  },

  create(payload) {
    return request('/announcements/coordinator', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  delete(announcementId) {
    return request(`/announcements/coordinator/${announcementId}`, { method: 'DELETE' });
  },

  listForStudent() {
    return request('/announcements/student');
  },
};

export const deadlineApi = {
  getMyPolicies() {
    return request('/deadlines/policies/me');
  },


  listForCoordinator() {
    return request('/deadlines/coordinator');
  },

  create(payload) {
    return request('/deadlines/coordinator', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  update(deadlineId, payload) {
    return request(`/deadlines/coordinator/${deadlineId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  delete(deadlineId) {
    return request(`/deadlines/coordinator/${deadlineId}`, { method: 'DELETE' });
  },

  reopenExpiredApplications(deadlineId) {
    return request(`/deadlines/coordinator/${deadlineId}/reopen-expired-applications`, { method: 'POST' });
  },

  listForStudent() {
    return request('/deadlines/student', { cache: 'no-store' });
  },
};

export const messageApi = {
  searchUsers(search = '') {
    return request(`/messages/users?search=${encodeURIComponent(search)}`);
  },

  listConversations() {
    return request('/messages/conversations');
  },

  createConversation(participantIds, title = null) {
    return request('/messages/conversations', {
      method: 'POST',
      body: JSON.stringify({
        participant_ids: participantIds,
        title,
      }),
    });
  },

  listMessages(conversationId, afterId = 0) {
    return request(`/messages/conversations/${conversationId}/messages?after_id=${afterId}`);
  },

  sendMessage(conversationId, body) {
    return request(`/messages/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },

  sendAttachment(conversationId, body, file) {
    const formData = new FormData();
    formData.append('body', body || '');
    formData.append('file', file);
    return request(`/messages/conversations/${conversationId}/attachments`, {
      method: 'POST',
      body: formData,
      isFormData: true,
    });
  },

  viewAttachment(attachmentId) {
    return requestFile(`/messages/attachments/${attachmentId}/view`);
  },

  downloadAttachment(attachmentId) {
    return requestFile(`/messages/attachments/${attachmentId}/download`);
  },

  getUnreadCount() {
    return request('/messages/unread-count');
  },
};
