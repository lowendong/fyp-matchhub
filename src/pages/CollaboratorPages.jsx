import { useState } from 'react';
import { proposals } from '../data/mockData.js';
import { Avatar, Card, Field, PageHeader, SectionTitle, Table } from '../components/UI.jsx';

const collaboratorSubmissions = [
  {
    id: 'SUB-01',
    proposalId: 'PROP-01',
    student: 'Low En Dong',
    matric: '23052865',
    programme: 'Bachelor of Computer Science (Software Engineering)',
    projectTitle: 'Smart FYP Collaboration Portal with Industry Feedback',
    supervisor: 'Dr. Asmiza Abdul Sani',
    submittedOn: '15 Feb 2026, 10:30 AM',
    feedback: 'The project is useful, but the collaborator responsibility and expected deliverables should be more clearly defined.',
    files: [
      {
        name: 'Proposal Document (v1.0)',
        type: 'PDF',
        size: '1.4 MB',
        submittedOn: '15 Feb 2026, 10:30 AM',
        note: 'Initial proposal document with problem statement, scope, methodology, expected deliverables, and collaborator role.',
        feedback: 'The project direction is useful. Please explain the collaborator responsibility and data access more clearly.',
      },
      {
        name: 'Project Proposal Scope',
        type: 'Text Summary',
        size: '3 pages',
        submittedOn: '15 Feb 2026, 10:35 AM',
        note: 'Scope summary covering student progress tracking, feedback workflow, and viva panel visibility.',
        feedback: 'Scope is acceptable, but the workflow between supervisor, collaborator, and viva panel should be clearer.',
      },
      {
        name: 'Expected Outcome Summary',
        type: 'Document',
        size: '850 KB',
        submittedOn: '15 Feb 2026, 10:40 AM',
        note: 'Expected prototype output, evaluation plan, and final deliverables for collaborator review.',
        feedback: 'Expected outcome is realistic. Add measurable success criteria for each deliverable.',
      },
    ],
  },
  {
    id: 'SUB-02',
    proposalId: 'PROP-02',
    student: 'Nur Aina',
    matric: '23054102',
    programme: 'Bachelor of Computer Science (Artificial Intelligence)',
    projectTitle: 'AI Assistant for FYP Requirement Checking',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    submittedOn: '14 Feb 2026, 09:15 AM',
    feedback: 'The data source and validation method need to be explained more clearly before collaborator confirmation.',
    files: [
      {
        name: 'Progress Report (v2)',
        type: 'DOCX',
        size: '1.1 MB',
        submittedOn: '14 Feb 2026, 09:15 AM',
        note: 'Progress report with AI requirement checking workflow and early prototype screenshots.',
        feedback: 'Please explain the input data source and validation approach more clearly.',
      },
      {
        name: 'Prototype Screenshot Set',
        type: 'Image Pack',
        size: '4 files',
        submittedOn: '14 Feb 2026, 09:20 AM',
        note: 'Screenshots of the proposed requirement checking interface.',
        feedback: 'The interface is understandable, but the AI explanation section should be more specific.',
      },
      {
        name: 'Evaluation Plan',
        type: 'PDF',
        size: '690 KB',
        submittedOn: '14 Feb 2026, 09:28 AM',
        note: 'Planned usability testing and validation criteria.',
        feedback: 'Add how many testers will be involved and what task success metrics will be measured.',
      },
    ],
  },
];

export function CollaboratorDashboard({ setCurrentPage }) {
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Collaborator Workspace"
        title="Track progress and review student submissions"
        description="Use the progress tracking page to inspect student submissions and provide feedback."
        action={<button className="primary-btn" onClick={() => setCurrentPage('collaboratorProposals')}>Open Progress Tracking</button>}
      />
      <Card>
        <SectionTitle title="Quick access" subtitle="This dashboard is optional. Use Progress Tracking for the main collaborator workflow." />
        <button className="primary-btn" onClick={() => setCurrentPage('collaboratorProposals')}>Go to Progress Tracking</button>
      </Card>
    </div>
  );
}

export function CollaboratorProposals() {
  const [selectedProposalId, setSelectedProposalId] = useState(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const selectedProposal = proposals.find((proposal) => proposal.id === selectedProposalId);
  const selectedSubmission = collaboratorSubmissions.find((submission) => submission.proposalId === selectedProposalId) || collaboratorSubmissions[0];
  const selectedFile = selectedSubmission.files.find((file) => file.name === selectedFileName) || selectedSubmission.files[0];

  const openProposal = (proposalId) => {
    const submission = collaboratorSubmissions.find((item) => item.proposalId === proposalId) || collaboratorSubmissions[0];
    setSelectedProposalId(proposalId);
    setSelectedFileName(submission.files[0].name);
  };

  if (selectedProposal) {
    return (
      <div className="project-browser-page collaborator-progress-page">
        <section className="project-browser-hero compact-project-hero">
          <div className="project-browser-hero-inner hero-inner-with-action">
            <div>
              <div className="hero-title-inline">
                <h1>Track Progress and Provide Feedback</h1>
              </div>
              <p>Semester 2, 2025/2026</p>
              <span>⌂ Collaborator • Student Submission</span>
              <div className="hero-back-row">
                <button className="secondary-btn back-inline-btn back-only-btn" onClick={() => setSelectedProposalId(null)}>←</button>
              </div>
            </div>
          </div>
        </section>

        <section className="project-browser-content collaborator-progress-content">
          <div className="collab-feedback-grid polished-progress-grid">
            <Card className="submission-list-panel">
              <SectionTitle title="Student submission" />
              <div className="submission-student-card compact-submission-card">
                <Avatar name={selectedSubmission.student} />
                <div>
                  <strong>{selectedSubmission.student}</strong>
                  <span>{selectedSubmission.matric}</span>
                  <p>{selectedSubmission.programme}</p>
                </div>
              </div>
              <div className="submission-click-list">
                {selectedSubmission.files.map((file) => (
                  <button
                    type="button"
                    key={file.name}
                    className={selectedFile.name === file.name ? 'submission-click-row active' : 'submission-click-row'}
                    onClick={() => setSelectedFileName(file.name)}
                  >
                    <div>
                      <strong>{file.name}</strong>
                      <span>{selectedSubmission.projectTitle}</span>
                    </div>
                    <small>{file.submittedOn}</small>
                  </button>
                ))}
              </div>
            </Card>

            <Card className="feedback-editor-panel selected-file-feedback-panel">
              <div className="selected-submission-header selected-file-header">
                <div className="avatar-soft blue">{selectedSubmission.student.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div>
                <div>
                  <strong>{selectedSubmission.student} <span>({selectedSubmission.matric})</span></strong>
                  <p>{selectedSubmission.projectTitle}</p>
                </div>
                <div>
                  <small>Submitted</small>
                  <strong>{selectedFile.submittedOn}</strong>
                </div>
              </div>

              <div className="file-preview-card">
                <div>
                  <small>Selected submission</small>
                  <h3>{selectedFile.name}</h3>
                  <p>{selectedFile.note}</p>
                </div>
                <div className="file-preview-meta">
                  <span>{selectedFile.type}</span>
                  <strong>{selectedFile.size}</strong>
                  <button className="secondary-btn small">View File</button>
                </div>
              </div>

              <Field label="Feedback for this submission">
                <textarea rows="8" value={selectedFile.feedback} readOnly />
              </Field>
              <div className="sticky-actions align-right">
                <button className="secondary-btn">Save Draft</button>
                <button className="primary-btn">Submit Feedback</button>
              </div>
            </Card>
          </div>

          <Card className="recent-feedback-card">
            <SectionTitle title="Recent feedback history" />
            <div className="feedback-history-row">
              <div className="avatar-dark">LE</div>
              <div><strong>You provided feedback</strong><p>Good progress overall. Please clarify collaborator responsibilities and final deliverables.</p></div>
              <span>10 May 2026, 2:15 PM</span>
              <button className="secondary-btn small">View</button>
            </div>
            <div className="feedback-history-row">
              <Avatar name={selectedSubmission.student} />
              <div><strong>{selectedSubmission.student} uploaded revised submission</strong><p>{selectedFile.name}</p></div>
              <span>08 May 2026, 11:20 AM</span>
              <button className="secondary-btn small">View</button>
            </div>
          </Card>
        </section>
      </div>
    );
  }

  return (
    <div className="project-browser-page collaborator-progress-page">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Track Progress and Provide Feedback</h1>
          <p>Semester 2, 2025/2026</p>
          <span>⌂ Collaborator • Submission List</span>
        </div>
      </section>

      <section className="project-browser-content collaborator-progress-content">
        <Card>
          <Table
            columns={['Proposal', 'Student', 'Supervisor', 'Action']}
            rows={proposals}
            renderRow={(proposal) => (
              <tr key={proposal.id}>
                <td>
                  <button type="button" className="table-link-name" onClick={() => openProposal(proposal.id)}>{proposal.title}</button>
                  <span className="table-subtext">{proposal.id}</span>
                </td>
                <td>{proposal.student}</td>
                <td>{proposal.supervisor}</td>
                <td><button className="secondary-btn small" onClick={() => openProposal(proposal.id)}>Review</button></td>
              </tr>
            )}
          />
        </Card>
      </section>
    </div>
  );
}

export function CollaboratorProfile({ setCurrentPage }) {
  const [profile, setProfile] = useState({
    fullName: 'Low En Dong',
    organization: 'Industry Collaboration Partner',
    email: 'lowendong@gmail.com',
    phone: '+60 12-345 6789',
    role: 'Collaborator',
    availability: 'Tue & Thu, 3:00 PM – 5:00 PM',
    location: 'Remote / External Partner',
    expertise: 'Software system development, requirement analysis, dashboard review, and project feedback.',
    collaborationRole: 'Provide feedback on student progress, review project submissions, and support project evaluation.',
    notes: 'Prefer projects with clear scope, realistic timeline, and measurable outcomes.',
  });

  const updateProfile = (field, value) => setProfile((current) => ({ ...current, [field]: value }));

  return (
    <div className="page-stack collaborator-profile-page">
      <PageHeader
        eyebrow="Collaborator Profile"
        title="My collaborator profile"
        description="Edit the profile information used for collaboration feedback and project review."
        backAction={<button className="secondary-btn back-inline-btn back-only-btn" onClick={() => setCurrentPage('collaboratorProposals')}>←</button>}
      />

      <div className="collaborator-profile-page-clean">
        <div className="collaborator-profile-layout-clean">
        <Card className="collaborator-profile-side-clean">
          <div className="collaborator-profile-avatar-clean">LE</div>
          <h2>{profile.fullName}</h2>
          <p>Industry Collaborator</p>
          <div className="profile-side-line"><span>✉</span><strong>{profile.email}</strong></div>
          <div className="profile-side-line"><span>◎</span><strong>{profile.location}</strong></div>
          <div className="profile-side-line"><span>♧</span><strong>{profile.role}</strong></div>
          <button className="secondary-btn full">▧ Edit Photo</button>
        </Card>

        <Card className="collaborator-profile-form-clean">
          <div className="collaborator-profile-save-row">
            <button className="primary-btn">▣ Save Profile</button>
          </div>

          <div className="profile-form-section-clean">
            <h3>1. Basic Information</h3>
            <div className="form-grid two">
              <Field label="Full Name">
                <input value={profile.fullName} onChange={(event) => updateProfile('fullName', event.target.value)} />
              </Field>
              <Field label="Email Address">
                <input value={profile.email} onChange={(event) => updateProfile('email', event.target.value)} />
              </Field>
              <Field label="Phone Number">
                <input value={profile.phone} onChange={(event) => updateProfile('phone', event.target.value)} />
              </Field>
              <Field label="Organization">
                <input value={profile.organization} onChange={(event) => updateProfile('organization', event.target.value)} />
              </Field>
              <Field label="Role">
                <input value={profile.role} onChange={(event) => updateProfile('role', event.target.value)} />
              </Field>
              <Field label="Availability">
                <input value={profile.availability} onChange={(event) => updateProfile('availability', event.target.value)} />
              </Field>
            </div>
          </div>

          <div className="profile-form-section-clean">
            <h3>2. Collaboration Details</h3>
            <div className="form-grid two">
              <Field label="Expertise Area">
                <textarea value={profile.expertise} onChange={(event) => updateProfile('expertise', event.target.value)} />
              </Field>
              <Field label="Collaboration Role">
                <textarea value={profile.collaborationRole} onChange={(event) => updateProfile('collaborationRole', event.target.value)} />
              </Field>
            </div>
          </div>

          <div className="profile-form-section-clean">
            <h3>3. Additional Notes <span>(Optional)</span></h3>
            <Field label="">
              <textarea value={profile.notes} onChange={(event) => updateProfile('notes', event.target.value)} />
            </Field>
          </div>
        </Card>
        </div>
      </div>
    </div>
  );
}
