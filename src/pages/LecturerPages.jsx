import { useEffect, useMemo, useState } from 'react';
import { matchingResults, studentProfile } from '../data/mockData.js';
import { Badge, Card, Field, PageHeader, ProgressBar, ScoreRing, SectionTitle, StatCard, StatusPill, Table } from '../components/UI.jsx';
import { fypTitleApi, lecturerProfileApi, applicationApi, academicProjectApi } from '../services/api';

const lecturerProjectList = [
  {
    id: 'LP-01',
    title: 'AI-Based Student Project Recommendation System',
    status: 'Approved',
    allocated: 1,
    quota: 2,
    applicants: 6,
    assignedStudents: ['Nur Aina'],
    submittedAt: '12 May 2026',
  },
  {
    id: 'LP-02',
    title: 'Centralized FYP Title Review and Allocation Portal',
    status: 'Approved',
    allocated: 2,
    quota: 3,
    applicants: 8,
    assignedStudents: ['Low En Dong', 'Ong Wei Jie'],
    submittedAt: '13 May 2026',
  },
  {
    id: 'LP-03',
    title: 'Secure Document Upload and AI Profile Extraction for FYP Applications',
    status: 'Pending Coordinator Review',
    allocated: 0,
    quota: 2,
    applicants: 4,
    assignedStudents: [],
    submittedAt: '14 May 2026',
  },
  {
    id: 'LP-04',
    title: 'Explainable Matching Dashboard for Student-Project Allocation',
    status: 'Rejected',
    allocated: 0,
    quota: 2,
    applicants: 5,
    assignedStudents: [],
    submittedAt: '15 May 2026',
  },
];

const draftProjectList = [
  {
    id: 'DRAFT-01',
    title: 'Academic Project Notification and Reminder System',
    allocated: 0,
    quota: 2,
    lastEdited: '18 May 2026',
    status: 'Draft',
  },
  {
    id: 'DRAFT-02',
    title: 'Supervisor Workload Monitoring Dashboard',
    allocated: 0,
    quota: 3,
    lastEdited: '19 May 2026',
    status: 'Draft',
  },
];

const projectApplicants = {
  'LP-01': [
    {
      id: 'S-002',
      name: 'Nur Aina',
      matricNo: '23052865',
      cgpa: 3.81,
      email: 'nuraina@siswa.um.edu.my',
      choiceNo: 1,
      skills: ['Python', 'NLP', 'Machine Learning'],
      suitability: 93,
      status: 'Recommended Match',
      profileSummary: 'Student has strong machine learning and NLP background with experience in text processing and AI prototype development.',
      interests: ['AI Recommendation', 'NLP', 'Academic Support System'],
      courses: ['Machine Learning', 'Data Mining', 'Database'],
      documents: ['CV_NurAina.pdf', 'Transcript_NurAina.pdf', 'AI_Portfolio.pdf'],
      aiReasons: [
        'The project requires AI recommendation and matching logic, which matches the student\'s NLP and machine learning skills.',
        'The student has completed relevant AI and database courses needed for the proposed implementation.',
        'The uploaded portfolio shows previous experience in text classification and recommendation-based prototypes.',
      ],
      aiRisks: 'Frontend implementation experience should be checked during lecturer review.',
    },
    {
      id: 'S-004',
      name: 'Aisyah Rahman',
      matricNo: 'WIF220205',
      cgpa: 3.66,
      email: 'aisyah@siswa.um.edu.my',
      choiceNo: 2,
      skills: ['Python', 'Data Processing', 'React'],
      suitability: 86,
      status: 'Shortlisted',
      profileSummary: 'Student has balanced frontend and data processing skills suitable for an AI-assisted academic platform.',
      interests: ['Recommendation System', 'Student Support', 'Dashboard'],
      courses: ['Database', 'Software Engineering', 'Machine Learning'],
      documents: ['CV_Aisyah.pdf', 'Transcript_Aisyah.pdf'],
      aiReasons: [
        'The student selected this title as Choice 2, showing strong preference for the project area.',
        'React and Python skills are suitable for implementing the frontend and AI service prototype.',
        'The student\'s coursework matches the system analysis and database requirements.',
      ],
      aiRisks: 'AI model evaluation plan may need lecturer guidance.',
    },
    {
      id: 'S-005',
      name: 'Lim Jia En',
      matricNo: 'WIF220317',
      cgpa: 3.48,
      email: 'jiaen@siswa.um.edu.my',
      choiceNo: 4,
      skills: ['UI/UX', 'React', 'Testing'],
      suitability: 78,
      status: 'Waitlisted',
      profileSummary: 'Student is stronger in interface design and testing than AI algorithm development.',
      interests: ['UI/UX', 'Student Portal', 'Software Testing'],
      courses: ['Software Engineering', 'Software Testing', 'Database'],
      documents: ['CV_LimJiaEn.pdf', 'Transcript_LimJiaEn.pdf'],
      aiReasons: [
        'The student can support interface design and usability testing for the recommendation portal.',
        'The preference rank is lower compared with other applicants.',
        'Technical AI skill match is moderate, so this student is better kept as waitlisted.',
      ],
      aiRisks: 'May need additional support for AI model development.',
    },
  ],
  'LP-02': [
    {
      id: 'S-001',
      name: 'Low En Dong',
      matricNo: studentProfile.matricNo,
      cgpa: studentProfile.cgpa,
      email: studentProfile.email,
      choiceNo: 1,
      skills: ['React.js', 'Python', 'MySQL'],
      suitability: 96,
      status: 'Recommended Match',
      profileSummary: studentProfile.extractedSummary,
      interests: studentProfile.interests,
      courses: studentProfile.courses,
      documents: studentProfile.documents.map((doc) => doc.name),
      aiReasons: [
        'The student selected this title as Choice 1, which indicates the highest project preference.',
        'React.js, Python, FastAPI, and MySQL match the expected implementation stack for the allocation portal.',
        'The student\'s interests in academic systems, dashboards, and automation are strongly aligned with the project scope.',
        'Completed courses such as Database, Software Engineering, and Software Testing support the project requirements.',
      ],
      aiRisks: 'Backend integration and matching algorithm should be monitored during development.',
    },
    {
      id: 'S-006',
      name: 'Tan Kai Ming',
      matricNo: '23054102',
      cgpa: 3.56,
      email: 'tankaiming@siswa.um.edu.my',
      choiceNo: 3,
      skills: ['Analytics', 'Python', 'Dashboard'],
      suitability: 84,
      status: 'Waitlisted',
      profileSummary: 'Student has analytics and dashboard skills but less direct experience in academic workflow systems.',
      interests: ['Dashboard', 'Data Visualization', 'Decision Support'],
      courses: ['Database', 'Data Analytics', 'Software Engineering'],
      documents: ['CV_TanKaiMing.pdf', 'Transcript_TanKaiMing.pdf'],
      aiReasons: [
        'The student can contribute to allocation analytics and dashboard visualization.',
        'Choice 3 ranking indicates interest but not the highest preference.',
        'Core database and analytics background is relevant to system reporting functions.',
      ],
      aiRisks: 'May need more support for full-stack workflow implementation.',
    },
    {
      id: 'S-007',
      name: 'Ong Wei Jie',
      matricNo: '23051234',
      cgpa: 3.62,
      email: 'ongweijie@siswa.um.edu.my',
      choiceNo: 2,
      skills: ['React', 'Requirement Analysis', 'MySQL'],
      suitability: 88,
      status: 'Shortlisted',
      profileSummary: 'Student has good requirement analysis and database skills for academic management system development.',
      interests: ['Academic Management', 'Workflow System', 'Database'],
      courses: ['Software Engineering', 'Database', 'Human Computer Interaction'],
      documents: ['CV_OngWeiJie.pdf', 'Transcript_OngWeiJie.pdf', 'Prototype_Samples.pdf'],
      aiReasons: [
        'The student\'s requirement analysis skill supports workflow design and stakeholder requirement mapping.',
        'Choice 2 ranking shows strong preference for this title.',
        'Database and React skills match the main implementation needs.',
      ],
      aiRisks: 'AI-based suitability explanation component may require additional learning.',
    },
  ],
  'LP-03': [
    {
      id: 'S-008',
      name: 'Chong Mei Yee',
      matricNo: 'WIF220612',
      cgpa: 3.69,
      email: 'meiyee@siswa.um.edu.my',
      choiceNo: 2,
      skills: ['Security', 'Python', 'Document Processing'],
      suitability: 90,
      status: 'Recommended Match',
      profileSummary: 'Student has document processing and basic security knowledge suitable for secure upload workflows.',
      interests: ['Document Management', 'Security', 'AI Extraction'],
      courses: ['Database', 'Software Testing', 'Information Security'],
      documents: ['CV_ChongMeiYee.pdf', 'Transcript_ChongMeiYee.pdf'],
      aiReasons: [
        'The student\'s document processing skill directly matches the project objective.',
        'Security coursework supports secure upload and file validation requirements.',
        'Python skill is suitable for future extraction and validation modules.',
      ],
      aiRisks: 'Need to confirm experience with file storage implementation.',
    },
  ],
  'LP-04': [
    {
      id: 'S-009',
      name: 'Michelle Lee',
      matricNo: 'WIF220733',
      cgpa: 3.74,
      email: 'michellelee@siswa.um.edu.my',
      choiceNo: 1,
      skills: ['Data Visualization', 'React', 'Python'],
      suitability: 92,
      status: 'Recommended Match',
      profileSummary: 'Student has strong visualization and frontend skills for explainable dashboard development.',
      interests: ['Explainable AI', 'Dashboard', 'Matching Algorithm'],
      courses: ['Data Visualization', 'Database', 'Machine Learning'],
      documents: ['CV_MichelleLee.pdf', 'Transcript_MichelleLee.pdf', 'Dashboard_Portfolio.pdf'],
      aiReasons: [
        'The student selected this title as Choice 1.',
        'Visualization and React skills strongly match dashboard development.',
        'Python background supports algorithm explanation and scoring experiments.',
      ],
      aiRisks: 'Need to define clear explainability metrics with supervisor.',
    },
  ],
};

const ownProposalSubmissions = [
  {
    id: 'OP-01',
    studentId: 'SP-101',
    studentName: 'Nur Aina',
    matricNo: '23052865',
    cgpa: 3.81,
    email: 'nuraina@siswa.um.edu.my',
    phone: '+60 12-332 7781',
    submittedOn: '16 May 2026, 9:20 AM',
    proposedTitle: 'Adaptive FYP Topic Recommendation Assistant for Students',
    projectArea: 'Software Engineering',
    potentialCollaborator: 'FSKTM iLMIAH Support Team',
    proposalDescription: 'A web-based assistant that helps students explore suitable FYP titles based on skills, completed courses, and project interests while giving explanation for each recommendation.',
    expectedOutcome: 'A prototype with student profiling, recommendation logic, explanation panel, and lecturer review interface.',
    studentSkills: ['Python', 'NLP', 'Machine Learning', 'React'],
    tools: ['VS Code', 'React', 'MySQL Workbench'],
    interests: ['Recommendation System', 'Academic Support', 'NLP'],
    courses: ['Machine Learning', 'Database', 'Software Engineering'],
    documents: ['CV_NurAina.pdf', 'Transcript_NurAina.pdf', 'ProposalDraft_NurAina.pdf'],
    lecturerDecision: 'Pending Review',
    reviewOutcome: 'Approved',
    approvedOn: '16 May 2026, 10:30 AM',
    fitScore: 93,
    duplicateStatus: 'Low duplicate risk',
    scopeStatus: 'Strong scope fit',
    aiSummary: "The title is strongly aligned with the lecturer's direction in AI-assisted academic management systems and the student has suitable technical background to complete the project.",
    aiReasons: [
      "The proposed problem is relevant to academic project support and fits the lecturer's accepted scope for intelligent academic systems.",
      "The student's Python, machine learning, and React skills support both the recommendation engine and the web interface.",
      'The expected outcome is realistic for FYP level because it focuses on a working prototype instead of a very large enterprise system.',
    ],
    duplicateFindings: [
      'No exact duplicate title was found in past senior titles.',
      'There is a moderately similar past topic: "Student Project Recommendation Platform" (2024/2025), but the current proposal adds explainable recommendation and student profiling.',
    ],
    lecturerDirectionAnalysis: "The proposal matches the lecturer's expected direction because it focuses on recommendation logic, academic workflow, and a clear user-centered prototype scope.",
    aiConcerns: 'The student should further clarify evaluation method and how recommendation accuracy will be measured.',
  },
  {
    id: 'OP-02',
    studentId: 'SP-102',
    studentName: 'Tan Kai Ming',
    matricNo: '23054102',
    cgpa: 3.56,
    email: 'tankaiming@siswa.um.edu.my',
    phone: '+60 16-440 9812',
    submittedOn: '17 May 2026, 11:05 AM',
    proposedTitle: 'Dashboard for Monitoring FYP Supervisor Workload Distribution',
    projectArea: 'Software Engineering',
    potentialCollaborator: 'FSKTM Administration Unit',
    proposalDescription: 'A dashboard to visualize current FYP supervision load, student distribution, and workload balancing indicators for faculty management.',
    expectedOutcome: 'A reporting dashboard with workload charts, filters, and summary indicators for management review.',
    studentSkills: ['Analytics', 'Python', 'Dashboard', 'MySQL'],
    tools: ['Power BI', 'Python', 'MySQL Workbench'],
    interests: ['Dashboard', 'Decision Support', 'Data Visualization'],
    courses: ['Data Analytics', 'Software Engineering', 'Database'],
    documents: ['CV_TanKaiMing.pdf', 'Transcript_TanKaiMing.pdf'],
    lecturerDecision: 'Pending',
    reviewOutcome: 'Pending',
    approvedOn: '',
    fitScore: 81,
    duplicateStatus: 'Medium duplicate risk',
    scopeStatus: 'Moderate scope fit',
    aiSummary: "The proposal is related to academic management but is more dashboard-oriented than AI-oriented, so it partially fits the lecturer's direction and may need refinement.",
    aiReasons: [
      "The topic is useful for academic monitoring and can still fit the lecturer's general academic system direction.",
      'The student has good analytics and dashboard skills to build the proposed solution.',
      'The proposed scope is feasible, but the current title has less emphasis on intelligent or decision-support functionality.',
    ],
    duplicateFindings: [
      'A similar prior title was identified: "Supervisor Monitoring Dashboard" (2023/2024).',
      'The current proposal should differentiate itself through workload prediction or decision-support features if the student wants stronger originality.',
    ],
    lecturerDirectionAnalysis: "The proposal is acceptable but should be refined to better match the lecturer's expected scope such as allocation support, automation, or decision-support analysis.",
    aiConcerns: 'Originality should be strengthened and the project should avoid being only a simple visualization dashboard.',
  },
  {
    id: 'OP-03',
    studentId: 'SP-103',
    studentName: 'Ong Wei Jie',
    matricNo: '23051234',
    cgpa: 3.62,
    email: 'ongweijie@siswa.um.edu.my',
    phone: '+60 14-552 2091',
    submittedOn: '18 May 2026, 2:35 PM',
    proposedTitle: 'Centralized Final Report Submission and Similarity Tracking Portal',
    projectArea: 'Software Engineering',
    potentialCollaborator: 'UM Digital Library',
    proposalDescription: 'A portal for students to upload final reports, track submission progress, and detect similar report titles and submissions across past semesters.',
    expectedOutcome: 'A working portal with report submission workflow, status tracking, and duplicate-title checking support.',
    studentSkills: ['Requirement Analysis', 'React', 'MySQL'],
    tools: ['React', 'MySQL Workbench', 'Figma'],
    interests: ['Academic Workflow', 'Document Management', 'Database'],
    courses: ['Database', 'Software Engineering', 'Human Computer Interaction'],
    documents: ['CV_OngWeiJie.pdf', 'Transcript_OngWeiJie.pdf', 'Prototype_Samples.pdf'],
    lecturerDecision: 'Pending',
    reviewOutcome: 'Pending',
    approvedOn: '',
    fitScore: 89,
    duplicateStatus: 'Low duplicate risk',
    scopeStatus: 'Good scope fit',
    aiSummary: "The proposed title is well aligned with academic workflow management and has a clear system scope suitable for FYP implementation.",
    aiReasons: [
      "The topic addresses a real academic process and supports centralized workflow management, which matches the lecturer's preferred area.",
      'The student has relevant requirement analysis and database background for this type of information system.',
      'The feature set is manageable and appropriate for a final year project prototype.',
    ],
    duplicateFindings: [
      'No exact duplicate was found in recent records.',
      'Some partial similarity exists with "Final Report Upload System" from a past cycle, but the similarity-tracking component adds a clear distinction.',
    ],
    lecturerDirectionAnalysis: "The proposal is suitable because it focuses on centralized academic workflow, document handling, and a practical implementation scope.",
    aiConcerns: 'The student should clearly define whether similarity tracking is title-based only or includes document metadata comparison.',
  },
];

function getSortedProjects(projects) {
  const statusOrder = {
    Approved: 1,
    'Pending Coordinator Review': 2,
    Rejected: 3,
  };
  return [...projects].sort((a, b) => (statusOrder[a.status] || 9) - (statusOrder[b.status] || 9));
}

function getCurrentUserDisplayName(currentUser, fallback = 'Lecturer') {
  const fullName = currentUser?.full_name || currentUser?.name;
  const splitName = `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim();

  return (fullName || splitName || fallback).trim();
}

export function LecturerDashboard({ setCurrentPage, currentUser }) {
  const approvedTitles = lecturerProjectList.filter((project) => project.status === 'Approved');
  const pendingTitles = lecturerProjectList.filter((project) => project.status === 'Pending Coordinator Review');
  const totalApplicants = approvedTitles.reduce((sum, project) => sum + project.applicants, 0);
  const welcomeName = getCurrentUserDisplayName(currentUser);

  const dashboardProjects = [
    { title: 'AI-Based Student Project Recommendation System', meta: 'Quota 1/2 • 6 applicants', status: 'Approved' },
    { title: 'Centralized FYP Title Review and Allocation Portal', meta: 'Quota 2/3 • 8 applicants', status: 'Approved' },
    { title: 'Secure Document Upload and AI Profile Extraction for FYP Applications', meta: 'Quota 0/2 • Not published to students', status: 'Pending' },
    { title: 'Explainable Matching Dashboard for Student-Project Allocation', meta: 'Quota 0/2 • Not published to students', status: 'Rejected' },
  ];

  const dashboardProposals = [
    { title: 'Adaptive FYP Topic Recommendation Assistant for Students', student: 'Nur Aina', fit: '93%', status: 'Approved' },
    { title: 'Dashboard for Monitoring FYP Supervisor Workload Distribution', student: 'Tan Kai Ming', fit: '81%', status: 'Pending' },
    { title: 'Centralized Final Report Submission and Similarity Tracking Portal', student: 'Ong Wei Jie', fit: '89%', status: 'Pending' },
  ];

  return (
    <div className="page-stack lecturer-dashboard-page refined-lecturer-dashboard">
      <div className="lecturer-dashboard-hero-row">
        <div>
          <h1>Welcome {welcomeName}!</h1>
          <p>⌂ Dashboard • Latest Updated</p>
        </div>
      </div>

      <div className="lecturer-dashboard-summary-grid refined-dashboard-stats simplified-dashboard-stats">
        <Card className="lecturer-dashboard-summary-card refined-dashboard-stat green-card">
          <div className="dashboard-stat-icon green">✓</div>
          <div>
            <span>Approved titles</span>
            <strong>{approvedTitles.length}</strong>
          </div>
        </Card>
        <Card className="lecturer-dashboard-summary-card refined-dashboard-stat orange-card">
          <div className="dashboard-stat-icon orange">!</div>
          <div>
            <span>Pending review</span>
            <strong>{pendingTitles.length}</strong>
          </div>
        </Card>
        <Card className="lecturer-dashboard-summary-card refined-dashboard-stat blue-card">
          <div className="dashboard-stat-icon blue">👥</div>
          <div>
            <span>Applicants</span>
            <strong>{totalApplicants}</strong>
          </div>
        </Card>
        <Card className="lecturer-dashboard-summary-card refined-dashboard-stat purple-card">
          <div className="dashboard-stat-icon purple">▤</div>
          <div>
            <span>Own proposals</span>
            <strong>{ownProposalSubmissions.length}</strong>
          </div>
        </Card>
      </div>

      <div className="lecturer-dashboard-main-panels">
        <Card className="lecturer-dashboard-panel created-title-status-panel">
          <div className="lecturer-card-heading-row">
            <div>
              <h2>FYP Project Status</h2>
            </div>
            <button className="ghost-btn small icon-btn" onClick={() => setCurrentPage('lecturerProjects')}>↗ Open projects</button>
          </div>
          <div className="dashboard-title-list refined-title-list">
            {dashboardProjects.map((project) => (
              <button key={project.title} type="button" onClick={() => setCurrentPage('lecturerProjects')}>
                <div>
                  <strong>{project.title}</strong>
                  <span>{project.meta}</span>
                </div>
                <StatusPill status={project.status} />
              </button>
            ))}
          </div>
        </Card>

        <Card className="lecturer-dashboard-panel own-proposal-focus-card refined-proposal-panel">
          <div className="lecturer-card-heading-row">
            <div>
              <h2>Student own-title submissions</h2>
            </div>
            <button className="ghost-btn small icon-btn" onClick={() => setCurrentPage('lecturerApplicants')}>↗ Open proposals</button>
          </div>
          <div className="dashboard-proposal-list refined-proposal-list">
            {dashboardProposals.map((proposal) => (
              <button key={proposal.title} type="button" onClick={() => setCurrentPage('lecturerApplicants')}>
                <div>
                  <strong>{proposal.title}</strong>
                  <span>{proposal.student} • Fit {proposal.fit}</span>
                </div>
                <StatusPill status={proposal.status} />
              </button>
            ))}
          </div>
        </Card>
      </div>

      <Card className="lecturer-dashboard-next-action refined-next-action-panel">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Recommended next actions</h2>
            <p>Focus on tasks that support the current FYP application cycle.</p>
          </div>
        </div>
        <div className="next-action-grid refined-next-actions">
          <button onClick={() => setCurrentPage('lecturerProjects')}>
            <span className="next-action-icon">♙</span>
            <div>
              <strong>Review project applicants</strong>
              <span>Open approved titles and approve suitable students within quota.</span>
            </div>
            <b>›</b>
          </button>
          <button onClick={() => setCurrentPage('lecturerApplicants')}>
            <span className="next-action-icon">▤</span>
            <div>
              <strong>Check own-proposed titles</strong>
              <span>Review proposal details, duplicate risk, and student profile information.</span>
            </div>
            <b>›</b>
          </button>
          <button onClick={() => setCurrentPage('lecturerProjects')}>
            <span className="next-action-icon">✎</span>
            <div>
              <strong>Update project title details</strong>
              <span>Edit title requirements, quota, skills, collaborators, and expected outcomes.</span>
            </div>
            <b>›</b>
          </button>
        </div>
      </Card>

      <footer className="dashboard-footer-note">
        <span>© 2025 Universiti Malaya. All rights reserved.</span>
        <a href="#">Privacy Policy</a>
        <span>|</span>
        <a href="#">Terms of Use</a>
      </footer>
    </div>
  );
}

export function LecturerProjects() {
  const [mode, setMode] = useState('list');
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedDraft, setSelectedDraft] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [studentStatus, setStudentStatus] = useState({});
  const [approvedStudents, setApprovedStudents] = useState({});
  const [backendProjects, setBackendProjects] = useState([]);
const [backendDrafts, setBackendDrafts] = useState([]);
const [applicants, setApplicants] = useState([]);
const [isLoadingApplicants, setIsLoadingApplicants] = useState(false);

    const emptyTitleForm = {
  title: '',
  requiredSkills: '',
  preferredSkills: '',
  potentialCollaborator: '',
  tools: '',
  prerequisiteCourses: '',
  description: '',
  expectedOutcome: '',
  quota: 2,
};

const [formData, setFormData] = useState(emptyTitleForm);

  function convertBackendTitle(title) {
  const statusMap = {
    draft: 'Draft',
    pending: 'Pending Coordinator Review',
    approved: 'Approved',
    rejected: 'Rejected',
  };

  return {
    id: title.id,
    title: title.title,
    status: statusMap[title.status] || title.status,
    allocated: title.allocated_count || 0,
    quota: title.quota || 2,
    applicants: 0,
    assignedStudents: [],
    submittedAt: title.submitted_at
      ? new Date(title.submitted_at).toLocaleDateString()
      : '-',

    requiredSkills: title.required_skills
      ? title.required_skills.split(',').map((item) => item.trim())
      : [],
    preferredSkills: title.preferred_skills
      ? title.preferred_skills.split(',').map((item) => item.trim())
      : [],
    collaborators: title.potential_collaborator
      ? title.potential_collaborator.split(',').map((item) => item.trim())
      : [],
    tools: title.tools
      ? title.tools.split(',').map((item) => item.trim())
      : [],
    prerequisites: title.prerequisite_courses
      ? title.prerequisite_courses.split(',').map((item) => item.trim())
      : [],
    description: title.description || '',
    outcome: title.expected_outcome || '',
    lastEdited: title.updated_at
      ? new Date(title.updated_at).toLocaleDateString()
      : '-',
  };
}


async function loadMyLecturerTitles() {
  try {
    const titles = await fypTitleApi.getMyLecturerTitles();

    const convertedTitles = titles.map(convertBackendTitle);

    setBackendProjects(
      convertedTitles.filter((title) => title.status !== 'Draft')
    );

    setBackendDrafts(
      convertedTitles.filter((title) => title.status === 'Draft')
    );
  } catch (error) {
    alert(error.message || 'Failed to load lecturer titles.');
  }
}

useEffect(() => {
  loadMyLecturerTitles();
}, []);



  const sortedProjects = useMemo(() => getSortedProjects(backendProjects), [backendProjects]);

  function splitTextToList(value) {
  if (!value) return [];

  return String(value)
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitDocuments(value) {
  if (!value) return [];

  return String(value)
    .split('||')
    .map((item) => {
      const [id, ...nameParts] = item.split('::');

      return {
        id: Number(id),
        name: nameParts.join('::').trim(),
      };
    })
    .filter((doc) => doc.id && doc.name);
}

  const currentApplicants = useMemo(() => {
  if (!selectedProject) return [];

  return applicants.map((applicant) => {
    const studentId = applicant.student_id;
    const allocationExplanation = Array.isArray(applicant.allocation_explanation)
      ? applicant.allocation_explanation
      : [];
    const scoreComponents = Array.isArray(applicant.score_components)
      ? applicant.score_components
      : [];

    return {
      id: studentId,
      name: applicant.student_name || '-',
      matricNo: applicant.matric_number || '-',
      cgpa: applicant.cgpa ?? '-',
      email: applicant.student_email || '-',
      choiceNo: applicant.rank_position,

      skills: splitTextToList(applicant.technical_skills),
      tools: splitTextToList(applicant.tools_proficiency),
      courses: splitTextToList(applicant.completed_courses),
      documents: splitDocuments(applicant.uploaded_documents),

      allocationScore: applicant.allocation_score ?? 0,
      suitability: applicant.suitability_score ?? 0,
      gaConfidence: applicant.ga_selection_confidence ?? 0,
      titleApplicantRank: applicant.title_applicant_rank,
      titleApplicantCount: applicant.title_applicant_count ?? 0,
      comparisonSummary: applicant.comparison_summary || '',
      scoreComponents,

      status:
        studentStatus[`${selectedProject.id}-${studentId}`] ||
        (applicant.is_allocated ? 'Assigned' : 'Ranked Applicant'),

      profileSummary:
        applicant.ai_summary ||
        `${applicant.student_name || 'This student'} selected this title as Choice ${applicant.rank_position}.`,

      interests: [],

      aiReasons: allocationExplanation.length > 0
        ? allocationExplanation
        : [
            `The student selected this title as Choice ${applicant.rank_position}.`,
            applicant.technical_skills
              ? `Technical skills: ${applicant.technical_skills}.`
              : 'No technical skills provided.',
            applicant.tools_proficiency
              ? `Tools: ${applicant.tools_proficiency}.`
              : 'No tools information provided.',
          ],

      aiRisks: 'Lecturer should review the student profile before approval.',
    };
  });
}, [selectedProject, applicants, studentStatus]);

  const selectedForProject = useMemo(() => {
    if (!selectedProject) return [];
    const ids = approvedStudents[selectedProject.id] || [];
    return ids.map((id) => currentApplicants.find((student) => student.id === id)).filter(Boolean);
  }, [approvedStudents, currentApplicants, selectedProject]);

  const isQuotaFull = selectedProject ? selectedForProject.length >= selectedProject.quota : false;

  function getProjectStatusLabel(status) {
    return status === 'Pending Coordinator Review' ? 'Pending' : status;
  }

  async function loadApplicants(titleId) {
  setIsLoadingApplicants(true);

  try {
    const data = await applicationApi.getLecturerTitleApplicants(titleId);
    setApplicants(data);
    setApprovedStudents((previous) => ({
      ...previous,
      [titleId]: data.filter((item) => item.is_allocated).map((item) => item.student_id),
    }));
  } catch (error) {
    console.error('Failed to load applicants:', error);
    setApplicants([]);
  } finally {
    setIsLoadingApplicants(false);
  }
}

useEffect(() => {
  function refreshOpenApplicantList(event) {
    if (event?.type === 'visibilitychange' && document.visibilityState !== 'visible') {
      return;
    }

    if (mode === 'applicants' && selectedProject?.id) {
      loadApplicants(selectedProject.id);
    }
  }

  window.addEventListener('focus', refreshOpenApplicantList);
  document.addEventListener('visibilitychange', refreshOpenApplicantList);

  return () => {
    window.removeEventListener('focus', refreshOpenApplicantList);
    document.removeEventListener('visibilitychange', refreshOpenApplicantList);
  };
}, [mode, selectedProject]);

  function openApplicants(project) {
  if (project.status !== 'Approved') return;

  setSelectedProject(project);
  setSelectedDraft(null);
  setSelectedStudent(null);
  setApplicants([]);
  setMode('applicants');

  loadApplicants(project.id);
}

  function openProjectDetail(project) {
  fillFormFromProject(project);

  setSelectedProject(project);
  setSelectedDraft(null);
  setSelectedStudent(null);
  setMode('projectDetail');
}

  function fillFormFromProject(project) {
  setFormData({
    title: project.title || '',
    requiredSkills: Array.isArray(project.requiredSkills)
      ? project.requiredSkills.join(', ')
      : project.requiredSkills || '',
    preferredSkills: Array.isArray(project.preferredSkills)
      ? project.preferredSkills.join(', ')
      : project.preferredSkills || '',
    potentialCollaborator: Array.isArray(project.collaborators)
      ? project.collaborators.join(', ')
      : project.potentialCollaborator || '',
    tools: Array.isArray(project.tools)
      ? project.tools.join(', ')
      : project.tools || '',
    prerequisiteCourses: Array.isArray(project.prerequisites)
      ? project.prerequisites.join(', ')
      : project.prerequisiteCourses || '',
    description: project.description || '',
    expectedOutcome: project.outcome || project.expectedOutcome || '',
    quota: project.quota || 2,
  });
}

  function openDraft(project) {
  fillFormFromProject(project);

  setSelectedDraft(project);
  setSelectedProject(null);
  setSelectedStudent(null);
  setMode('editDraft');
}

  function backToProjectList() {
    setSelectedProject(null);
    setSelectedDraft(null);
    setSelectedStudent(null);
    setMode('list');
  }

  function backToApplicants() {
    setSelectedStudent(null);
    setMode('applicants');
  }

  async function approveStudent(student) {
    if (!selectedProject) return;
    const existing = approvedStudents[selectedProject.id] || [];
    const alreadyAssigned = existing.includes(student.id);
    if (!alreadyAssigned && existing.length >= selectedProject.quota) return;

    try {
      await applicationApi.approveRankedTitleStudent(selectedProject.id, student.id);
      const key = `${selectedProject.id}-${student.id}`;
      setStudentStatus((previous) => ({ ...previous, [key]: 'Assigned' }));
      setSelectedStudent((previous) => previous && previous.id === student.id ? { ...previous, status: 'Assigned' } : previous);
      await Promise.all([
        loadApplicants(selectedProject.id),
        loadMyLecturerTitles(),
      ]);
    } catch (error) {
      alert(error.message || 'Failed to confirm this student allocation.');
    }
  }

    function updateFormData(field, value) {
    setFormData((current) => ({
      ...current,
      [field]: value,
    }));
  }

    async function handleSubmitForReview() {
  try {
    const payload = {
      title: formData.title,
      required_skills: formData.requiredSkills,
      preferred_skills: formData.preferredSkills,
      potential_collaborator: formData.potentialCollaborator,
      tools: formData.tools,
      prerequisite_courses: formData.prerequisiteCourses,
      description: formData.description,
      expected_outcome: formData.expectedOutcome,
      quota: Number(formData.quota || 2),
      submit: true,
    };

    if (mode === 'editDraft' && selectedDraft?.id) {
      await fypTitleApi.updateLecturerTitle(selectedDraft.id, payload);
      alert('Draft submitted for coordinator review.');
    } else {
      await fypTitleApi.createLecturerTitle(payload);
      alert('FYP title submitted for coordinator review.');
    }

    await loadMyLecturerTitles();
    setMode('list');
  } catch (error) {
    alert(error.message || 'Failed to submit title.');
  }
}

  async function handleSaveDraft() {
  try {
    const payload = {
      title: formData.title,
      required_skills: formData.requiredSkills,
      preferred_skills: formData.preferredSkills,
      potential_collaborator: formData.potentialCollaborator,
      tools: formData.tools,
      prerequisite_courses: formData.prerequisiteCourses,
      description: formData.description,
      expected_outcome: formData.expectedOutcome,
      quota: Number(formData.quota || 2),
      submit: false,
    };

    if (mode === 'editDraft' && selectedDraft?.id) {
      await fypTitleApi.updateLecturerTitle(selectedDraft.id, payload);
      alert('Draft updated successfully.');
    } else {
      await fypTitleApi.createLecturerTitle(payload);
      alert('FYP title saved as draft.');
    }

    await loadMyLecturerTitles();
    setMode('list');
  } catch (error) {
    alert(error.message || 'Failed to save draft.');
  }
}


async function handleDeleteTitle(project) {
  if (project.status === 'Approved') {
    alert('Approved title cannot be deleted.');
    return;
  }

  const confirmed = window.confirm(`Are you sure you want to delete "${project.title}"?`);

  if (!confirmed) {
    return;
  }

  try {
    await fypTitleApi.deleteLecturerTitle(project.id);
    await loadMyLecturerTitles();
    alert('FYP title deleted successfully.');
  } catch (error) {
    alert(error.message || 'Failed to delete FYP title.');
  }
}

async function handleViewApplicantDocument(doc) {
  if (!selectedProject || !selectedStudent) return;

  try {
    const blob = await applicationApi.viewApplicantDocument(
      selectedProject.id,
      selectedStudent.id,
      doc.id
    );

    const fileUrl = URL.createObjectURL(blob);
    window.open(fileUrl, '_blank', 'noopener,noreferrer');

    setTimeout(() => {
      URL.revokeObjectURL(fileUrl);
    }, 60000);
  } catch (error) {
    alert(error.message || 'Failed to open document.');
  }
}

  function renderTitleForm({ isDraft = false, draft = null } = {}) {
    const source = selectedProject || draft || {};
    const isApprovedEdit = mode === 'projectDetail' && source.status === 'Approved';
    const title = isDraft
      ? 'Edit draft FYP title'
      : isApprovedEdit
        ? 'Edit approved FYP title'
        : mode === 'projectDetail'
          ? 'Edit project title details'
          : 'Create new FYP title';
    const headerTrail = isDraft
      ? '⌂ FYP Project • Edit Draft'
      : mode === 'projectDetail'
        ? '⌂ FYP Project • Edit Project Title'
        : '⌂ FYP Project • Create New Title';

    const defaultQuota = source.quota || 2;
    const defaultAllocated = source.allocated || 0;
    const primaryLabel = isDraft
      ? 'Submit Draft for Review'
      : isApprovedEdit
        ? 'Save Changes'
        : 'Submit for Coordinator Review';

    const showFormButtons = mode === 'create' || mode === 'editDraft';
    const showTopSubmitButton = mode === 'create';

    return (
      <div className="page-stack lecturer-create-title-page">
        <PageHeader
          title={title}
          description={headerTrail}
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToProjectList}>←</button>}
          action={showTopSubmitButton && (
  <button
    type="button"
    className="primary-btn"
    onClick={handleSubmitForReview}
  >
    {primaryLabel}
  </button>
)}    />

        <Card className="lecturer-create-form-card">
          <SectionTitle title="Project title details" />
          <div className="form-grid">
            <Field label="Project title">
  <input
    value={formData.title}
    placeholder="Enter FYP title"
    onChange={(event) => updateFormData('title', event.target.value)}
  />
</Field>
            <Field label="No of Student">
              <div className="student-count-input">
                <input value={defaultAllocated} readOnly />
                <span>/</span>
                <select
  value={String(formData.quota)}
  onChange={(event) => updateFormData('quota', event.target.value)}
>
                  {[1, 2, 3, 4, 5].map((value) => <option key={value} value={String(value)}>{value}</option>)}
                </select>
              </div>
            </Field>
            <Field label="Required skills">
  <input
    placeholder="React, Python, MySQL"
    value={formData.requiredSkills}
    onChange={(event) => updateFormData('requiredSkills', event.target.value)}
  />
</Field>
           <Field label="Preferred skills">
  <input
    placeholder="FastAPI, NLP, UI/UX"
    value={formData.preferredSkills}
    onChange={(event) => updateFormData('preferredSkills', event.target.value)}
  />
</Field>
           <Field label="Potential collaborator">
  <input
    placeholder="Optional collaborator"
    value={formData.potentialCollaborator}
    onChange={(event) => updateFormData('potentialCollaborator', event.target.value)}
  />
</Field>
           <Field label="Tools">
  <input
    placeholder="React.js, Flask, MySQL"
    value={formData.tools}
    onChange={(event) => updateFormData('tools', event.target.value)}
  />
</Field>
            <div className="field field-span-2">
              <span>Prerequisite courses</span>
             <input
  placeholder="Database, Software Engineering"
  value={formData.prerequisiteCourses}
  onChange={(event) => updateFormData('prerequisiteCourses', event.target.value)}
/>
            </div>
          </div>
          <Field label="Project description">
  <textarea
    rows="5"
    value={formData.description}
    onChange={(event) => updateFormData('description', event.target.value)}
  />
</Field>
         <Field label="Expected outcome">
  <textarea
    rows="4"
    value={formData.expectedOutcome}
    onChange={(event) => updateFormData('expectedOutcome', event.target.value)}
  />
</Field>
          {showFormButtons && (
  <div className="sticky-actions align-right">
    <button
      type="button"
      className="secondary-btn"
      onClick={handleSaveDraft}
    >
      Save Draft
    </button>

    <button
      type="button"
      className="primary-btn"
      onClick={handleSubmitForReview}
    >
      {primaryLabel}
    </button>
  </div>
)}
        </Card>
      </div>
    );
  }

  if (mode === 'create') return renderTitleForm();
  if (mode === 'editDraft') return renderTitleForm({ isDraft: true, draft: selectedDraft });
  if (mode === 'projectDetail' && selectedProject) return renderTitleForm();

  if (selectedStudent && selectedProject) {
    const assigned = selectedForProject.some((student) => student.id === selectedStudent.id);
    const disableApprove = assigned || (!assigned && isQuotaFull);
    return (
      <div className="page-stack lecturer-review-page">
        <PageHeader
          eyebrow="Student Application Review"
          title="Student Profile"
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToApplicants}>←</button>}
        />

        <div className="lecturer-student-detail-grid">
          <Card className="student-profile-review-card">
            <div className="student-review-header student-review-header-with-choice">
              <div className="student-review-avatar">{selectedStudent.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div>
              <div className="student-review-identity">
                <h2>{selectedStudent.name}</h2>
                <p>{selectedStudent.matricNo} • CGPA {selectedStudent.cgpa}</p>
                <span>{selectedStudent.email}</span>
              </div>
              <div className="selected-choice-inline-card">
                <span>Selected choice</span>
                <strong>Choice {selectedStudent.choiceNo}</strong>
              </div>
            </div>

            <SectionTitle title="Student profile information" />
            <div className="student-review-block">
              <strong>Technical skills</strong>
              <div className="tag-row compact-tags">{selectedStudent.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
            </div>
            <div className="student-review-block">
  <strong>Tools proficiency</strong>
  <div className="tag-row compact-tags">
    {selectedStudent.tools && selectedStudent.tools.length > 0
      ? selectedStudent.tools.map((tool) => <span key={tool}>{tool}</span>)
      : <span>-</span>}
  </div>
</div>
            <div className="student-review-block">
              <strong>Completed courses</strong>
              <ul>{selectedStudent.courses.map((course) => <li key={course}>{course}</li>)}</ul>
            </div>
            <div className="student-review-block">
              <strong>Extracted summary</strong>
              <p>{selectedStudent.profileSummary}</p>
            </div>
            <div className="student-review-block">
  <strong>Uploaded documents</strong>
  <div className="student-doc-chip-list">
    {selectedStudent.documents && selectedStudent.documents.length > 0
  ? selectedStudent.documents.map((doc) => (
      <button
        type="button"
        key={doc.id}
        className="uploaded-file-name-clean"
        onClick={() => handleViewApplicantDocument(doc)}
        title="Click to view document"
      >
        📄 {doc.name}
      </button>
    ))
  : <span>-</span>}
  </div>
</div>
          </Card>

          <Card className="ai-review-card">
            <div className="ai-review-top">
              <div>
                <Badge tone="purple">Suggested Allocation Analysis</Badge>
                <h2>{selectedStudent.allocationScore}% allocation score</h2>
                <p>{selectedStudent.comparisonSummary || 'Compared with applicants for the same title.'}</p>
              </div>
              <ScoreRing value={selectedStudent.allocationScore} />
            </div>

            <div className="allocation-score-meta">
              <div>
                <span>Title rank</span>
                <strong>
                  {selectedStudent.titleApplicantRank && selectedStudent.titleApplicantCount
                    ? `${selectedStudent.titleApplicantRank}/${selectedStudent.titleApplicantCount}`
                    : '-'}
                </strong>
              </div>
              <div>
                <span>GA confidence</span>
                <strong>{selectedStudent.gaConfidence}%</strong>
              </div>
              <div>
                <span>Suitability</span>
                <strong>{selectedStudent.suitability}%</strong>
              </div>
            </div>

            <div className="ai-reason-list">
              {selectedStudent.aiReasons.map((reason, index) => (
                <div key={reason}>
                  <span>{index + 1}</span>
                  <p>{reason}</p>
                </div>
              ))}
            </div>

            {selectedStudent.scoreComponents.length > 0 && (
              <div className="allocation-breakdown-grid">
                {selectedStudent.scoreComponents.map((component) => (
                  <div key={component.key}>
                    <span>{component.label}</span>
                    <strong>{component.comparison_score}%</strong>
                    <small>{component.weight}% EWM weight</small>
                  </div>
                ))}
              </div>
            )}

            <div className="student-review-block caution-block">
              <strong>Review note</strong>
              <p>{selectedStudent.aiRisks}</p>
            </div>

            <div className="ai-project-summary-box">
              <span>Applied project</span>
              <strong>{selectedProject.title}</strong>
              <p>Quota {selectedForProject.length}/{selectedProject.quota} • {currentApplicants.length} applicants</p>
            </div>

            <div className="sticky-actions align-right">
              <button className="primary-btn" disabled={disableApprove} onClick={() => approveStudent(selectedStudent)}>{assigned ? 'Assigned' : isQuotaFull ? 'Quota Full' : 'Approve'}</button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  if (mode === 'applicants' && selectedProject) {
    return (
      <div className="page-stack lecturer-applicant-page">
        <PageHeader
          eyebrow="Lecturer Project Applicants"
          title="Recommended Students for This Project"
          description="⌂ FYP Project • FYP Project List"
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={backToProjectList}>←</button>}
        />

        <Card className="selected-student-card compact-selected-card selected-student-wide-card">
          <div className="lecturer-card-heading-row no-margin-bottom">
            <div>
              <h2>{selectedProject.title}</h2>
            </div>
            <Badge tone="blue">{selectedForProject.length}/{selectedProject.quota} selected</Badge>
          </div>
          {selectedForProject.length > 0 ? (
            <div className="selected-student-list compact-selected-list">
              {selectedForProject.map((student) => (
                <button key={student.id} type="button" onClick={() => setSelectedStudent(student)}>
                  <strong>{student.name}</strong>
                  <span>Choice {student.choiceNo} • {student.allocationScore}% allocation</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="empty-note">No student has been assigned for this title yet.</p>
          )}
        </Card>

        <Card className="applicant-review-board-card">
          <div className="lecturer-card-heading-row applicant-review-heading">
            <div>
              <h2>Applicant List</h2>
            </div>
            <Badge tone="blue">{currentApplicants.length}</Badge>
          </div>

          <Table
            columns={['Student', 'Choice No.', 'Technical skills', 'Tools', 'Suggested Allocation', 'Action', '']}
            rows={currentApplicants}
            renderRow={(student) => {
              const assigned = selectedForProject.some((item) => item.id === student.id);
              const disableApprove = assigned || (!assigned && isQuotaFull);
              return (
                <tr key={student.id} className={assigned ? 'assigned-applicant-row' : ''}>
                  <td>
                    <button type="button" className="table-link-name applicant-name-normal-link" onClick={() => setSelectedStudent(student)}>
                      {student.name}
                    </button>
                    <span className="table-subtext">CGPA {student.cgpa}</span>
                  </td>
                  <td><span className="choice-normal-text">Choice {student.choiceNo}</span></td>
                  <td><div className="tag-row compact-tags">{student.skills.map((skill) => <span key={skill}>{skill}</span>)}</div></td>
                  <td>
  <div className="tag-row compact-tags">
    {student.tools && student.tools.length > 0
      ? student.tools.map((tool) => <span key={tool}>{tool}</span>)
      : <span>-</span>}
  </div>
</td>
                  <td><ScoreRing value={student.allocationScore} /></td>
                  <td>
                    <button className="primary-btn small" disabled={disableApprove} onClick={() => approveStudent(student)}>
                      {assigned ? 'Assigned' : isQuotaFull ? 'Quota Full' : 'Approve'}
                    </button>
                  </td>
                  <td className="applicant-row-arrow-cell">
                    <button
                      type="button"
                      className="row-arrow-btn applicant-review-arrow"
                      aria-label={`Review ${student.name}`}
                      onClick={() => setSelectedStudent(student)}
                    >
                      ›
                    </button>
                  </td>
                </tr>
              );
            }}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="page-stack lecturer-project-list-page">
      <PageHeader
        title="FYP Project"
        description="⌂ FYP Project • FYP Project List"
      />

      <Card className="lecturer-created-project-card lecturer-title-directory-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>FYP Project List</h2>
          </div>
          <button
  type="button"
  className="primary-btn small"
  onClick={() => {
    setFormData(emptyTitleForm);
    setSelectedDraft(null);
    setSelectedProject(null);
    setSelectedStudent(null);
    setMode('create');
  }}
>
  Create New Title
</button>
        </div>

        <Table
  columns={['No.', 'Project Title', 'Status', 'Applicants', 'No of Student', 'Name of Student', '']}
          rows={sortedProjects}
          renderRow={(project, index) => {
            const isApproved = project.status === 'Approved';
            return (
              <tr key={project.id}>
                <td>{index + 1}</td>
                <td>
                  <button type="button" className="table-link-name project-title-normal-link" onClick={() => openProjectDetail(project)}>
                    {project.title}
                  </button>
                </td>
                <td><StatusPill status={getProjectStatusLabel(project.status)} /></td>
                <td>{isApproved ? project.applicants : '—'}</td>
                <td>{project.allocated}/{project.quota}</td>
                <td>
  <span className="student-name-list">
    {project.assignedStudents?.length
      ? project.assignedStudents.map((studentName) => (
          <span key={studentName} className="student-name-line">
            {studentName}
          </span>
        ))
      : '—'}
  </span>
</td>

<td className="project-row-action-cell">
  {project.status !== 'Approved' && (
    <button
      type="button"
      className="delete-title-icon-btn"
      onClick={() => handleDeleteTitle(project)}
      title="Delete title"
      aria-label="Delete title"
    >
      🗑
    </button>
  )}

  <button
    type="button"
    className="row-arrow-btn"
    aria-label={`View applicants for ${project.title}`}
    onClick={() => openApplicants(project)}
  >
    ›
  </button>
</td>
              </tr>
            );
          }}
        />
      </Card>

      <Card className="lecturer-created-project-card draft-project-list-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Draft</h2>

          </div>
          <Badge tone="purple">Draft</Badge>
        </div>

        <Table
          columns={['No', 'Project Title', 'Status', 'Last Edited', '']}
          rows={backendDrafts}
          renderRow={(project, index) => (
            <tr key={project.id}>
              <td>{index + 1}</td>
              <td>
                <button type="button" className="table-link-name project-title-normal-link" onClick={() => openDraft(project)}>{project.title}</button>
              </td>
              <td><StatusPill status={getProjectStatusLabel(project.status)} /></td>
              <td>{project.lastEdited}</td>
              <td className="draft-row-arrow-cell">
  <button
  type="button"
  className="delete-title-icon-btn"
  onClick={() => handleDeleteTitle(project)}
  title="Delete draft"
  aria-label="Delete draft"
>
  🗑
</button>
</td>
            </tr>
          )}
        />
      </Card>
    </div>
  );
}

function formatLecturerProposalDate(value) {
  if (!value) return 'Not available';

  const parsedDate = new Date(value);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  return String(value);
}

function splitProposalTextList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);

  return String(value || '')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getOwnProposalReviewOutcome(status) {
  const value = String(status || '').toLowerCase();
  if (value.includes('approved')) return 'Approved';
  if (value.includes('rejected')) return 'Rejected';
  return 'Pending';
}

function estimateOwnProposalFitScore(proposal) {
  let score = 68;
  if (proposal.title) score += 7;
  if (proposal.area) score += 5;
  if (proposal.description) score += 8;
  if (proposal.outcome) score += 6;
  if (proposal.tools || proposal.student_tools_proficiency) score += 4;
  return Math.min(score, 92);
}

function getOwnProposalScopeStatus(score) {
  if (score >= 85) return 'Good scope fit';
  if (score >= 76) return 'Moderate scope fit';
  return 'Needs lecturer review';
}

function getOwnProposalInitials(name) {
  const initials = String(name || '')
    .split(' ')
    .map((part) => part.trim()[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return initials || 'ST';
}

function convertLecturerOwnProposal(proposal) {
  const reviewOutcome = getOwnProposalReviewOutcome(proposal.status);
  const tools = splitProposalTextList(proposal.tools || proposal.student_tools_proficiency);
  const skills = splitProposalTextList(proposal.student_technical_skills);
  const courses = splitProposalTextList(proposal.student_completed_courses);
  const fitScore = estimateOwnProposalFitScore(proposal);
  const scopeStatus = getOwnProposalScopeStatus(fitScore);

  return {
    id: proposal.id,
    studentId: proposal.student_id,
    studentName: proposal.student_name || 'Student',
    matricNo: proposal.student_matric_number || `STU-${proposal.student_id}`,
    cgpa: proposal.student_cgpa ?? 'Not available',
    email: proposal.student_email || 'Not available',
    phone: 'Not available',
    submittedOn: formatLecturerProposalDate(proposal.submitted_at),
    proposedTitle: proposal.title || 'Untitled proposal',
    projectArea: proposal.area || 'Not specified',
    potentialCollaborator: proposal.collaborator || 'Not specified',
    proposalDescription: proposal.description || 'No project description submitted.',
    expectedOutcome: proposal.outcome || 'No expected outcome submitted.',
    studentSkills: skills.length ? skills : ['Not specified'],
    tools: tools.length ? tools : ['Not specified'],
    interests: proposal.area ? [proposal.area] : [],
    courses: courses.length ? courses : ['Not specified'],
    documents: [],
    lecturerDecision: proposal.lecturer_response || (reviewOutcome === 'Pending' ? 'Pending' : `${reviewOutcome} by Lecturer`),
    reviewOutcome,
    approvedOn: reviewOutcome === 'Approved' ? formatLecturerProposalDate(proposal.reviewed_at) : '',
    fitScore,
    duplicateStatus: 'Pending duplicate review',
    scopeStatus,
    aiSummary: proposal.student_ai_summary || 'This proposal is stored in the backend and is ready for lecturer review.',
    aiReasons: [
      proposal.description ? 'The student provided a project description for lecturer review.' : 'The proposal does not include a detailed project description yet.',
      proposal.outcome ? 'The expected outcome is available for checking against FYP scope.' : 'The expected outcome should be clarified before approval.',
      tools.length ? `Declared tools include ${tools.slice(0, 3).join(', ')}.` : 'No tools were declared by the student.',
    ],
    duplicateFindings: ['Duplicate checking has not been run yet for this backend submission.'],
    lecturerDirectionAnalysis: 'Review this proposal against your preferred scope, supervision capacity, and title originality before approving.',
    aiConcerns: 'Confirm that the title is original, feasible for one FYP cycle, and aligned with the lecturer supervision direction.',
  };
}
export function LecturerApplicants() {
  const [proposalRows, setProposalRows] = useState([]);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);
  const [proposalLoading, setProposalLoading] = useState(true);
  const [proposalError, setProposalError] = useState('');
  const [proposalAction, setProposalAction] = useState({ id: null, decision: '' });

  useEffect(() => {
    let isActive = true;

    async function loadLecturerOwnProposals() {
      try {
        setProposalLoading(true);
        setProposalError('');
        const proposals = await applicationApi.getLecturerOwnProposals();
        if (!isActive) return;
        setProposalRows((proposals || []).map(convertLecturerOwnProposal));
      } catch (error) {
        if (!isActive) return;
        setProposalRows([]);
        setProposalError(error.message || 'Failed to load student own-proposed titles.');
      } finally {
        if (isActive) setProposalLoading(false);
      }
    }

    loadLecturerOwnProposals();

    return () => {
      isActive = false;
    };
  }, []);

  const selectedSubmission = proposalRows.find((item) => item.id === selectedSubmissionId) || null;
  const approvedSubmissions = proposalRows.filter((item) => item.reviewOutcome === 'Approved');
  const pendingSubmissions = proposalRows.filter((item) => item.reviewOutcome === 'Pending');

  const handleProposalDecision = async (submissionId, decision) => {
    try {
      setProposalError('');
      setProposalAction({ id: submissionId, decision });
      const updatedProposal = await applicationApi.reviewOwnProposal(submissionId, {
        status: decision,
        lecturer_response: decision === 'Approved' ? 'Approved by Lecturer' : 'Rejected by Lecturer',
      });
      const updatedRow = convertLecturerOwnProposal(updatedProposal);
      setProposalRows((current) => current.map((item) => (item.id === submissionId ? updatedRow : item)));
    } catch (error) {
      setProposalError(error.message || `Failed to ${decision.toLowerCase()} this proposal.`);
    } finally {
      setProposalAction({ id: null, decision: '' });
    }
  };

  if (selectedSubmission) {
    const isSelectedActionSaving = proposalAction.id === selectedSubmission.id;

    return (
      <div className="page-stack lecturer-own-proposal-page">
        <PageHeader
          eyebrow="Student-Proposed Title Review"
          title="Student Title"
          backAction={<button type="button" className="secondary-btn back-inline-btn back-only-btn" onClick={() => setSelectedSubmissionId(null)}>←</button>}
        />

        {proposalError && <div className="form-alert error">{proposalError}</div>}

        <div className="lecturer-student-detail-grid own-proposal-detail-grid">
          <div className="own-proposal-left-stack">
            <Card className="student-profile-review-card own-proposal-submitted-card">
              <div className="student-review-header">
                <div className="student-review-avatar">{getOwnProposalInitials(selectedSubmission.studentName)}</div>
                <div>
                  <h2>{selectedSubmission.studentName}</h2>
                  <p>{selectedSubmission.matricNo} • CGPA {selectedSubmission.cgpa}</p>
                  <span>{selectedSubmission.email}</span>
                </div>
              </div>

              <div className="review-info-grid own-proposal-summary-grid">
                <div className="full-span">
                  <span>Project title</span>
                  <strong>{selectedSubmission.proposedTitle}</strong>
                </div>
                <div className="plain-tools-field">
                  <span>Tools</span>
                  <p className="plain-tools-text">{selectedSubmission.tools.join(', ')}</p>
                </div>
                <div>
                  <span>Potential collaborator</span>
                  <strong>{selectedSubmission.potentialCollaborator}</strong>
                </div>
              </div>

              <SectionTitle title="Description" />
              <div className="student-review-block">
                <strong>Project description</strong>
                <p>{selectedSubmission.proposalDescription}</p>
              </div>
              <div className="student-review-block">
                <strong>Expected outcome</strong>
                <p>{selectedSubmission.expectedOutcome}</p>
              </div>
            </Card>

            <Card className="student-profile-review-card own-proposal-profile-card">
              <SectionTitle title="Student profile details" />
              <div className="student-review-block">
                <strong>Technical skills</strong>
                <div className="tag-row compact-tags">{selectedSubmission.studentSkills.map((skill) => <span key={skill}>{skill}</span>)}</div>
              </div>
              <div className="student-review-block">
                <strong>Completed courses</strong>
                <ul>{selectedSubmission.courses.map((course) => <li key={course}>{course}</li>)}</ul>
              </div>
              <div className="student-review-block">
                <strong>Uploaded documents</strong>
                {selectedSubmission.documents.length > 0 ? (
                  <div className="student-doc-chip-list">
                    {selectedSubmission.documents.map((doc) => <span key={doc}>📄 {doc}</span>)}
                  </div>
                ) : (
                  <p className="empty-note">No uploaded document is linked to this proposal yet.</p>
                )}
              </div>
            </Card>
          </div>

          <Card className="ai-review-card">
            <div className="ai-review-top">
              <div>
                <Badge tone="purple">AI Review Summary</Badge>
                <h2>{selectedSubmission.fitScore}% fit</h2>
                <p>AI checks whether the student proposal suits the lecturer's direction and whether similar titles already exist.</p>
              </div>
              <ScoreRing value={selectedSubmission.fitScore} />
            </div>

            <div className="review-info-grid proposal-ai-metrics">
              <div>
                <span>Scope alignment</span>
                <strong>{selectedSubmission.scopeStatus}</strong>
              </div>
              <div>
                <span>Duplicate check</span>
                <strong>{selectedSubmission.duplicateStatus}</strong>
              </div>
            </div>

            <div className="student-review-block">
              <strong>AI overall conclusion</strong>
              <p>{selectedSubmission.aiSummary}</p>
            </div>

            <div className="ai-reason-list">
              {selectedSubmission.aiReasons.map((reason, index) => (
                <div key={reason}>
                  <span>{index + 1}</span>
                  <p>{reason}</p>
                </div>
              ))}
            </div>

            <div className="student-review-block">
              <strong>Duplicate and senior title checking</strong>
              <ul>{selectedSubmission.duplicateFindings.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
            <div className="student-review-block">
              <strong>Fit with lecturer expectation</strong>
              <p>{selectedSubmission.lecturerDirectionAnalysis}</p>
            </div>
            <div className="student-review-block caution-block">
              <strong>AI caution / refinement note</strong>
              <p>{selectedSubmission.aiConcerns}</p>
            </div>

            {selectedSubmission.reviewOutcome !== 'Approved' && (
              <div className="sticky-actions align-right">
                <button className="ghost-btn" disabled={isSelectedActionSaving} onClick={() => handleProposalDecision(selectedSubmission.id, 'Rejected')}>
                  {isSelectedActionSaving && proposalAction.decision === 'Rejected' ? 'Rejecting...' : 'Reject Proposal'}
                </button>
                <button className="primary-btn" disabled={isSelectedActionSaving} onClick={() => handleProposalDecision(selectedSubmission.id, 'Approved')}>
                  {isSelectedActionSaving && proposalAction.decision === 'Approved' ? 'Accepting...' : 'Accept Proposal'}
                </button>
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="page-stack lecturer-own-proposal-page">
      <PageHeader
        eyebrow="Own Proposal Management"
        title="Student Own-proposed Titles"
        description="⌂ FYP Project • Student Own-proposed Titles"
      />

      {proposalError && <div className="form-alert error">{proposalError}</div>}

      <Card className="approved-own-proposal-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Approved Student Own-proposed Titles</h2>
          </div>
          <Badge tone="green">{approvedSubmissions.length} approved</Badge>
        </div>
        {proposalLoading ? (
          <p className="empty-note">Loading approved student own-proposed titles...</p>
        ) : approvedSubmissions.length > 0 ? (
          <Table
            columns={['Student', 'Approved title', 'Approved on']}
            rows={approvedSubmissions}
            renderRow={(item) => (
              <tr key={`approved-${item.id}`}>
                <td>
                  <button type="button" className="table-link-name student-name-normal" onClick={() => setSelectedSubmissionId(item.id)}>{item.studentName}</button>
                  <span className="table-subtext">{item.matricNo}</span>
                </td>
                <td>
                  <button type="button" className="table-link-name proposal-title-normal-link" onClick={() => setSelectedSubmissionId(item.id)}>{item.proposedTitle}</button>
                </td>
                <td>
                  <div className="proposal-time-arrow-cell">
                    <span>{item.approvedOn || 'Not available'}</span>
                    <button
                      type="button"
                      className="row-arrow-btn"
                      aria-label={`View title details for ${item.proposedTitle}`}
                      onClick={() => setSelectedSubmissionId(item.id)}
                    >
                      ›
                    </button>
                  </div>
                </td>
              </tr>
            )}
          />
        ) : (
          <p className="empty-note">No student-submitted title has been approved yet.</p>
        )}
      </Card>

      <Card className="own-proposal-inbox-card">
        <div className="lecturer-card-heading-row">
          <div>
            <h2>Submission List</h2>
          </div>
          <Badge tone="blue">{pendingSubmissions.length} pending</Badge>
        </div>

        {proposalLoading ? (
          <p className="empty-note">Loading pending student own-proposed titles...</p>
        ) : pendingSubmissions.length > 0 ? (
          <Table
            columns={['Student', 'Submitted title', 'Submitted on', 'AI recommendation', 'Action']}
            rows={pendingSubmissions}
            renderRow={(item) => {
              const isActionSaving = proposalAction.id === item.id;

              return (
                <tr key={item.id}>
                  <td>
                    <span className="student-name-normal">{item.studentName}</span>
                    <span className="table-subtext">{item.matricNo}</span>
                  </td>
                  <td>
                    <button type="button" className="table-link-name proposal-title-normal-link" onClick={() => setSelectedSubmissionId(item.id)}>{item.proposedTitle}</button>
                  </td>
                  <td>{item.submittedOn}</td>
                  <td>
                    <div className="proposal-recommendation-cell">
                      <ScoreRing value={item.fitScore} />
                      <div>
                        <span className="scope-status-normal">{item.scopeStatus}</span>
                        <span className="table-subtext">{item.lecturerDecision}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="proposal-action-row">
                      <button
                        className={`primary-btn small ${item.reviewOutcome === 'Approved' ? 'is-active' : ''}`}
                        disabled={isActionSaving}
                        onClick={() => handleProposalDecision(item.id, 'Approved')}
                      >
                        {isActionSaving && proposalAction.decision === 'Approved' ? 'Approving...' : 'Approve'}
                      </button>
                      <button
                        className={`ghost-btn small reject-btn ${item.reviewOutcome === 'Rejected' ? 'is-active' : ''}`}
                        disabled={isActionSaving}
                        onClick={() => handleProposalDecision(item.id, 'Rejected')}
                      >
                        {isActionSaving && proposalAction.decision === 'Rejected' ? 'Rejecting...' : 'Reject'}
                      </button>
                      <button
                        type="button"
                        className="row-arrow-btn"
                        aria-label={`View title details for ${item.proposedTitle}`}
                        onClick={() => setSelectedSubmissionId(item.id)}
                      >
                        ›
                      </button>
                    </div>
                  </td>
                </tr>
              );
            }}
          />
        ) : (
          <p className="empty-note">No pending student own-proposed titles.</p>
        )}
      </Card>
    </div>
  );
}

export function LecturerProfile({ setCurrentPage }) {
  

  const [profileForm, setProfileForm] = useState({
  full_name: '',
  staff_id: '',
  email: '',
  phone_number: '',
  department: '',
  office_location: '',
  consultation_hours: '',
  expertise_research_area: '',
  preferred_scope: '',
  expected_fyp_level: '',
});

const [isSavingProfile, setIsSavingProfile] = useState(false);
const [profileMessage, setProfileMessage] = useState('');
const [profileError, setProfileError] = useState('');

function updateProfileField(field, value) {
  setProfileForm((current) => ({
    ...current,
    [field]: value,
  }));
}

function fillProfileFromBackend(profile) {
  setProfileForm({
    full_name: profile.full_name || '',
    staff_id: profile.staff_id || '',
    email: profile.email || '',
    phone_number: profile.phone_number || '',
    department: profile.department || '',
    office_location: profile.office_location || '',
    consultation_hours: profile.consultation_hours || '',
    expertise_research_area: profile.expertise_research_area || '',
    preferred_scope: profile.preferred_scope || '',
    expected_fyp_level: profile.expected_fyp_level || '',
  });
}

useEffect(() => {
  loadLecturerProfile();
}, []);

async function loadLecturerProfile() {
  try {
    const profile = await lecturerProfileApi.getMyProfile();
    fillProfileFromBackend(profile);
  } catch (error) {
    setProfileError(error.message || 'Failed to load lecturer profile.');
  }
}

async function handleSaveLecturerProfile() {
  setProfileMessage('');
  setProfileError('');
  setIsSavingProfile(true);

  try {
    const updatedProfile = await lecturerProfileApi.updateMyProfile({
      full_name: profileForm.full_name,
      staff_id: profileForm.staff_id,
      email: profileForm.email,
      phone_number: profileForm.phone_number,
      department: profileForm.department,
      office_location: profileForm.office_location,
      consultation_hours: profileForm.consultation_hours,
      expertise_research_area: profileForm.expertise_research_area,
      preferred_scope: profileForm.preferred_scope,
      expected_fyp_level: profileForm.expected_fyp_level,
    });

    fillProfileFromBackend(updatedProfile);

const fullName = updatedProfile.full_name || profileForm.full_name || '';
const nameParts = fullName.trim().split(' ');

const storedUser =
  JSON.parse(sessionStorage.getItem('fypAuthUser') || 'null') ||
  JSON.parse(localStorage.getItem('fypAuthUser') || 'null');

if (storedUser) {
  const updatedUser = {
    ...storedUser,
    first_name: nameParts[0] || storedUser.first_name,
    last_name: nameParts.slice(1).join(' ') || '',
    full_name: fullName,
    name: fullName,
    email: updatedProfile.email || profileForm.email || storedUser.email,
  };

  sessionStorage.setItem('fypAuthUser', JSON.stringify(updatedUser));
  localStorage.setItem('fypAuthUser', JSON.stringify(updatedUser));

  window.dispatchEvent(new Event('fypUserUpdated'));
}

setProfileMessage('Lecturer profile saved successfully.');
  } catch (error) {
    setProfileError(error.message || 'Failed to save lecturer profile.');
  } finally {
    setIsSavingProfile(false);
  }
}

  return (
    <div className="page-stack lecturer-profile-page">
      <PageHeader
        eyebrow="Lecturer Profile"
        title="My Profile"
                backAction={<button className="secondary-btn back-inline-btn back-only-btn" onClick={() => setCurrentPage('lecturerDashboard')}>←</button>}
      />

      <div className="lecturer-profile-grid">
        <Card className="lecturer-profile-summary-card">
  <div className="lecturer-profile-avatar">
    {profileForm.full_name
      ? profileForm.full_name
          .split(' ')
          .map((name) => name[0])
          .join('')
          .slice(0, 2)
          .toUpperCase()
      : 'LA'}
  </div>

  <h2>{profileForm.full_name || 'Lecturer'}</h2>
  <p>{profileForm.department || 'Department'}</p>

  <div className="profile-mini-list">
    <span>{profileForm.email || '-'}</span>
    <span>{profileForm.office_location || '-'}</span>
  </div>
</Card>

        <div className="lecturer-profile-content-grid">
          <Card className="lecturer-profile-form-card">
            <div className="lecturer-card-heading-row">
              <div>
                <h2>Supervisor Information</h2>
              </div>
              <button
  type="button"
  className="primary-btn"
  onClick={handleSaveLecturerProfile}
  disabled={isSavingProfile}
>
  {isSavingProfile ? 'Saving...' : 'Save Profile'}
</button>
            </div>
{profileError && <div className="form-alert error">{profileError}</div>}
{profileMessage && <div className="form-alert success">{profileMessage}</div>}
            <div className="form-grid two lecturer-profile-form-grid">
              <Field label="Full name">
                <input
  value={profileForm.full_name}
  onChange={(event) => updateProfileField('full_name', event.target.value)}
/>
              </Field>
              <Field label="Staff ID">
                <input
  value={profileForm.staff_id}
  onChange={(event) => updateProfileField('staff_id', event.target.value)}
/>
              </Field>
              <Field label="Email address">
               <input
  type="email"
  value={profileForm.email}
  onChange={(event) => updateProfileField('email', event.target.value)}
/>
              </Field>
              <Field label="Phone number">
                <input
  value={profileForm.phone_number}
  onChange={(event) => updateProfileField('phone_number', event.target.value)}
/>
              </Field>
              <Field label="Department">
  <select
    value={profileForm.department}
    onChange={(event) => updateProfileField('department', event.target.value)}
  >
    <option value="">Select department</option>
    <option value="Software Engineering">Software Engineering</option>
    <option value="Computer System & Network">Computer System & Network</option>
    <option value="Artificial Intelligence">Artificial Intelligence</option>
    <option value="Information System">Information System</option>
    <option value="Multimedia">Multimedia</option>
  </select>
</Field>
              <Field label="Office location">
               <input
  value={profileForm.office_location}
  onChange={(event) => updateProfileField('office_location', event.target.value)}
/>
              </Field>
              <Field label="Consultation hours">
                <input
  value={profileForm.consultation_hours}
  onChange={(event) => updateProfileField('consultation_hours', event.target.value)}
/>
              </Field>
            </div>

            <Field label="Expertise / Research area">
             <textarea
  value={profileForm.expertise_research_area}
  onChange={(event) => updateProfileField('expertise_research_area', event.target.value)}
/>
            </Field>
          </Card>

          <Card className="lecturer-profile-form-card lecturer-own-proposal-card">
            <div className="lecturer-card-heading-row lecturer-card-heading-single">
              <div>
                <h2>Student Own-proposed Titles</h2>
              </div>
            </div>

            <Field label="Preferred scope">
             <textarea
  value={profileForm.preferred_scope}
  onChange={(event) => updateProfileField('preferred_scope', event.target.value)}
/>
            </Field>
            <Field label="Expected FYP level">
             <textarea
  value={profileForm.expected_fyp_level}
  onChange={(event) => updateProfileField('expected_fyp_level', event.target.value)}
/>
            </Field>
          </Card>

          <div className="sticky-actions align-right lecturer-profile-actions">
            <button className="secondary-btn" onClick={() => setCurrentPage('lecturerDashboard')}>Cancel</button>
            <button
  type="button"
  className="primary-btn"
  onClick={handleSaveLecturerProfile}
  disabled={isSavingProfile}
>
  {isSavingProfile ? 'Saving...' : 'Save Profile'}
</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LecturerAcademicProjectPage({ currentUser, setCurrentPage }) {
  const [submissions, setSubmissions] = useState([]);
  const [activeType, setActiveType] = useState('monitoring');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function loadSubmissions() {
      try {
        setIsLoading(true);
        setError('');
        const data = await academicProjectApi.getLecturerSubmissions();
        if (!cancelled) setSubmissions(Array.isArray(data?.submissions) ? data.submissions : []);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load student submissions.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadSubmissions();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  const visibleSubmissions = useMemo(
    () => submissions.filter((submission) => submission.submission_type === activeType),
    [activeType, submissions]
  );
  return (
    <div className="academic-project-page lecturer-academic-project-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Academic Project 1</h1>
          <span>⌂ Academic Project 1 • Student Submissions</span>
        </div>
      </section>

      <section className="portal-hero-content lecturer-submission-content">
        <Card className="lecturer-submission-card">
          <div className="lecturer-submission-heading">
            <div>
              <h2>Student submissions</h2>
              <p>Links available to you based on your assignment for each project.</p>
            </div>
            <div className="submission-filter-tabs" role="tablist" aria-label="Submission type">
              {[
                ['monitoring', 'Monitoring'],
                ['viva', 'Viva'],
                ['final_report', 'Final Report'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={activeType === key ? 'active' : ''}
                  onClick={() => setActiveType(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && <div className="form-alert error lecturer-submission-alert">{error}</div>}
          <Table
            columns={activeType === 'final_report'
              ? ['Student', 'Project', 'Assigned as', 'Updated', 'Link']
              : ['Student', 'Project', 'Assigned as', 'Updated', 'Link', 'Evaluation']}
            rows={visibleSubmissions}
            renderRow={(submission) => (
              <tr key={submission.id}>
                <td>
                  <strong>{submission.student_name}</strong>
                  <span className="table-subtext">{submission.matric_number || 'Matric number unavailable'}</span>
                </td>
                <td>
                  <strong>{submission.project_title}</strong>
                  {submission.project_area && <span className="table-subtext">{submission.project_area}</span>}
                </td>
                <td><Badge tone={submission.relationship === 'Supervisor' ? 'blue' : 'green'}>{submission.relationship}</Badge></td>
                <td>{submission.updated_at ? new Date(submission.updated_at).toLocaleString('en-MY') : '-'}</td>
                <td className="submission-link-cell">
                  <a className="submission-visible-link" href={submission.link_url} target="_blank" rel="noreferrer">
                    {submission.link_url}
                  </a>
                </td>
                {activeType !== 'final_report' && (
                  <td>
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => {
                        setCurrentPage('lecturerEvaluation', { submissionId: submission.id });
                      }}
                    >
                      {submission.evaluation?.status === 'published'
                        ? 'View result'
                        : submission.evaluation ? 'Continue evaluation' : 'Evaluate'}
                    </button>
                  </td>
                )}
              </tr>
            )}
          />

          {!isLoading && visibleSubmissions.length === 0 && !error && (
            <div className="lecturer-submission-empty">No submissions are available for this view.</div>
          )}
          {isLoading && <div className="lecturer-submission-empty">Loading student submissions...</div>}
        </Card>

      </section>
    </div>
  );
}

export function LecturerEvaluationPage({ currentUser, setCurrentPage, routeParams }) {
  const [submission, setSubmission] = useState(null);
  const [evaluationForm, setEvaluationForm] = useState({ overall_result: '', feedback: '', criteria: {} });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [evaluationAction, setEvaluationAction] = useState('');
  const [evaluationNotice, setEvaluationNotice] = useState('');
  const [evaluationNoticeTone, setEvaluationNoticeTone] = useState('success');

  function populateEvaluation(item) {
    const allowedRatings = new Set(item.rating_options || []);
    const allowedOverallResults = new Set(item.overall_result_options || []);
    const savedRatings = Object.fromEntries(
      (item.evaluation?.criteria || []).map((criterion) => [
        criterion.code,
        allowedRatings.has(criterion.rating) ? criterion.rating : '',
      ])
    );
    setSubmission(item);
    setEvaluationForm({
      overall_result: allowedOverallResults.has(item.evaluation?.overall_result)
        ? item.evaluation.overall_result
        : '',
      feedback: item.evaluation?.feedback || '',
      criteria: Object.fromEntries(
        (item.rubric || []).map((criterion) => [criterion.code, savedRatings[criterion.code] || ''])
      ),
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function loadEvaluation() {
      const submissionId = Number(routeParams?.submissionId);
      if (!submissionId) {
        setError('No evaluation was selected. Return to student submissions and choose Evaluate.');
        setIsLoading(false);
        return;
      }
      try {
        setIsLoading(true);
        setError('');
        const data = await academicProjectApi.getLecturerSubmissions();
        const item = (Array.isArray(data?.submissions) ? data.submissions : [])
          .find((candidate) => candidate.id === submissionId && candidate.can_evaluate);
        if (!item) throw new Error('This submission was not found or is no longer assigned to you.');
        if (!cancelled) populateEvaluation(item);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Failed to load the evaluation.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadEvaluation();
    return () => { cancelled = true; };
  }, [currentUser?.id, routeParams?.submissionId]);

  function returnToSubmissions() {
    setCurrentPage('lecturerAcademicProject');
  }

  async function submitEvaluation(publish) {
    if (!submission || evaluationAction) return;
    const payload = {
      overall_result: evaluationForm.overall_result || null,
      feedback: evaluationForm.feedback || null,
      criteria: Object.fromEntries(
        Object.entries(evaluationForm.criteria).filter(([, rating]) => Boolean(rating))
      ),
    };
    setEvaluationAction(publish ? 'publish' : 'save');
    setEvaluationNotice('');
    try {
      const data = publish
        ? await academicProjectApi.publishEvaluation(submission.id, payload)
        : await academicProjectApi.saveEvaluationDraft(submission.id, payload);
      populateEvaluation({ ...submission, evaluation: data.evaluation });
      setEvaluationNoticeTone('success');
      setEvaluationNotice(publish ? 'Result published to the student.' : 'Evaluation draft saved.');
    } catch (actionError) {
      setEvaluationNoticeTone('error');
      setEvaluationNotice(actionError.message || 'Failed to save the evaluation.');
    } finally {
      setEvaluationAction('');
    }
  }

  return (
    <div className="academic-project-page lecturer-evaluation-page">
      <section className="project-browser-hero academic-hero">
        <div className="project-browser-hero-inner">
          <h1>Academic Project 1</h1>
          <span>⌂ Academic Project 1 • Evaluation</span>
        </div>
      </section>

      <section className="portal-hero-content lecturer-submission-content">
        {isLoading && <Card><div className="lecturer-submission-empty">Loading evaluation...</div></Card>}
        {!isLoading && error && (
          <Card>
            <div className="form-alert error">{error}</div>
            <div className="lecturer-evaluation-actions">
              <button type="button" className="secondary-btn" onClick={returnToSubmissions}>Back to submissions</button>
            </div>
          </Card>
        )}
        {!isLoading && submission && (
          <Card className="lecturer-evaluation-card">
            <div className="lecturer-evaluation-heading">
              <div>
                <h2>{submission.submission_type === 'monitoring' ? 'Monitoring' : 'Viva'} evaluation</h2>
                <p>{submission.student_name} · {submission.project_title}</p>
              </div>
              <Badge tone={submission.evaluation?.status === 'published' ? 'green' : 'amber'}>
                {submission.evaluation?.status === 'published' ? 'Published' : 'Draft'}
              </Badge>
            </div>

            <div className="lecturer-evaluation-body">
              <div className="student-result-summary">
                <span>
                  Evaluated by: <strong>{submission.evaluation?.evaluator_name
                    || currentUser?.full_name
                    || [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(' ')
                    || 'Current lecturer'}</strong>
                </span>
                <span>Overall Result: <strong>{evaluationForm.overall_result || 'Not selected'}</strong></span>
              </div>
              <div className="evaluation-rubric-wrap">
                <table className="evaluation-rubric-table">
                  <thead><tr><th>No</th><th>Criteria/Dimension</th><th>Evaluation</th></tr></thead>
                  <tbody>
                    {(submission.rubric || []).flatMap((criterion, index, criteria) => [
                      ...(index === 0 || criteria[index - 1].category !== criterion.category
                        ? [
                            <tr className="evaluation-category-row" key={`category-${criterion.category}`}>
                              <td colSpan="3">{criterion.category}</td>
                            </tr>,
                          ]
                        : []),
                      <tr key={criterion.code}>
                        <td>{index + 1}</td>
                        <td>{criterion.label}</td>
                        <td>
                          <select
                            value={evaluationForm.criteria[criterion.code] || ''}
                            disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                            onChange={(event) => setEvaluationForm((current) => ({
                              ...current,
                              criteria: { ...current.criteria, [criterion.code]: event.target.value },
                            }))}
                          >
                            <option value="">Select rating</option>
                            {(submission.rating_options || []).map((rating) => (
                              <option key={rating} value={rating}>{rating}</option>
                            ))}
                          </select>
                        </td>
                      </tr>,
                    ])}
                    <tr className="evaluation-category-row">
                      <td colSpan="3">Overall</td>
                    </tr>
                    <tr className="evaluation-overall-row">
                      <td />
                      <td><strong>Overall Result</strong></td>
                      <td>
                        <select
                          value={evaluationForm.overall_result}
                          disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                          onChange={(event) => setEvaluationForm((current) => ({ ...current, overall_result: event.target.value }))}
                        >
                          <option value="">Select overall result</option>
                          {(submission.overall_result_options || []).map((result) => (
                            <option key={result} value={result}>{result}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="evaluation-comment-box">
                <div className="evaluation-comment-title">Comment/Suggestion</div>
                <div className="evaluation-comment-control">
                  <textarea
                    rows="5"
                    value={evaluationForm.feedback}
                    disabled={submission.evaluation?.status === 'published' || Boolean(evaluationAction)}
                    onChange={(event) => setEvaluationForm((current) => ({ ...current, feedback: event.target.value }))}
                    placeholder="Enter comment or suggestion for the student"
                    aria-label="Comment or suggestion"
                  />
                </div>
              </div>

              {evaluationNotice && <div className={`form-alert ${evaluationNoticeTone}`}>{evaluationNotice}</div>}
              <div className="lecturer-evaluation-actions">
                <button type="button" className="ghost-btn" onClick={returnToSubmissions}>Back to submissions</button>
                {submission.evaluation?.status !== 'published' && (
                  <>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={Boolean(evaluationAction)}
                      onClick={() => submitEvaluation(false)}
                    >
                      {evaluationAction === 'save' ? 'Saving...' : 'Save draft'}
                    </button>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={Boolean(evaluationAction)}
                      onClick={() => submitEvaluation(true)}
                    >
                      {evaluationAction === 'publish' ? 'Publishing...' : 'Publish result'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}

export function MatchingPage() {
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Automated Matching Algorithm"
        title="Suggested allocation results"
        description="Suggested matches consider student ranking, suitability score, project requirements, and quota. Final approval remains with authorized academic staff."
        action={<button className="primary-btn">Export Allocation</button>}
      />
      <div className="stats-grid four">
        <StatCard label="Suggested students" value="3" helper="Ready to approve" tone="green" />
        <StatCard label="Waitlisted" value="1" helper="Quota conflict" tone="amber" />
        <StatCard label="Average match score" value="89%" helper="Current batch" tone="blue" />
        <StatCard label="Unmatched" value="0" helper="No issue found" tone="purple" />
      </div>
      <Card>
        <Table
          columns={['Student', 'Suggested Project', 'Supervisor', 'Preference', 'Score', 'Quota', 'Decision']}
          rows={matchingResults}
          renderRow={(row) => (
            <tr key={`${row.student}-${row.suggestedProject}`}>
              <td><strong>{row.student}</strong></td>
              <td>{row.suggestedProject}</td>
              <td>{row.supervisor}</td>
              <td>Rank {row.preferenceRank}</td>
              <td><ScoreRing value={row.score} /></td>
              <td>{row.quota}</td>
              <td><StatusPill status={row.decision} /></td>
            </tr>
          )}
        />
      </Card>
    </div>
  );
}
