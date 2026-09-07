export const roles = [
  { id: 'student', label: 'Student' },
  { id: 'lecturer', label: 'Lecturer / Supervisor' },
  { id: 'coordinator', label: 'FYP Coordinator' },
  { id: 'collaborator', label: 'Collaborator' },
  { id: 'admin', label: 'System Administrator' },
];

export const projects = [
  {
    id: 'FYP-2401',
    title: 'AI-Based Student Project Recommendation System',
    supervisor: 'Dr. Asmiza Abdul Sani',
    area: 'Artificial Intelligence',
    status: 'Open',
    quota: 2,
    allocated: 1,
    requiredSkills: ['Python', 'Machine Learning', 'React'],
    preferredSkills: ['FastAPI', 'MySQL', 'NLP'],
    prerequisites: ['WIA1006 Machine Learning', 'WIA2003 Database'],
    tools: ['React.js', 'FastAPI', 'MySQL', 'Sentence Embeddings'],
    description:
      'Develop a recommendation and matching platform that analyzes student profiles and project requirements to suggest suitable FYP titles.',
    outcome:
      'A working web-based prototype with student profiling, project ranking, suitability score, and lecturer review dashboard.',
    suitability: 91,
    demand: 18,
    collaborators: ['UM Academic Planning Unit'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2402',
    title: 'Centralized FYP Title Review and Allocation Portal',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    area: 'Software Engineering',
    status: 'Open',
    quota: 3,
    allocated: 2,
    requiredSkills: ['React', 'Database Design', 'UI/UX'],
    preferredSkills: ['Python', 'Agile', 'System Analysis'],
    prerequisites: ['WIA2001 Software Engineering', 'WIA2003 Database'],
    tools: ['React.js', 'Flask', 'MySQL'],
    description:
      'A centralized academic workflow system for project title submission, coordinator approval, ranking, and allocation monitoring.',
    outcome:
      'A professional web portal with role-based views, coordinator approval flow, and allocation traceability.',
    suitability: 96,
    demand: 24,
    collaborators: ['FSKTM ilMiah Committee'],
    duplicateRisk: 'Medium',
  },
  {
    id: 'FYP-2403',
    title: 'Secure Document Upload and AI Profile Extraction for FYP Applications',
    supervisor: 'Assoc. Prof. Dr. Liyana',
    area: 'Data Engineering',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['Python', 'Document Processing', 'Security'],
    preferredSkills: ['OCR', 'NLP', 'Cloud Storage'],
    prerequisites: ['WIA2003 Database', 'WIA3006 Software Testing'],
    tools: ['Python', 'React.js', 'MySQL'],
    description:
      'Build a secure document submission interface and extract important student information from CVs, transcripts, and certificates.',
    outcome:
      'A UI and backend-ready workflow for document validation, extracted profile review, and audit trail.',
    suitability: 84,
    demand: 11,
    collaborators: ['UM Digital Office'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2404',
    title: 'Collaborator Communication Workspace for Academic Project Supervision',
    supervisor: 'Dr. Hannyzzura',
    area: 'Collaboration Systems',
    status: 'Closing Soon',
    quota: 1,
    allocated: 0,
    requiredSkills: ['React', 'Workflow Design', 'Communication Tools'],
    preferredSkills: ['Notification Design', 'Requirement Analysis'],
    prerequisites: ['WIA2001 Software Engineering'],
    tools: ['React.js', 'Node.js', 'MySQL'],
    description:
      'Design a workspace where supervisors, collaborators, and students can review proposals, discuss feedback, and track decisions.',
    outcome:
      'A collaboration module with message thread, proposal review, status history, and feedback cards.',
    suitability: 78,
    demand: 8,
    collaborators: ['InnovateX Solutions', 'FSKTM Industry Network'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2405',
    title: 'Explainable Matching Dashboard for Student-Project Allocation',
    supervisor: 'Dr. Lim Wei Han',
    area: 'Decision Support',
    status: 'Full',
    quota: 2,
    allocated: 2,
    requiredSkills: ['Data Visualization', 'Algorithm Design', 'React'],
    preferredSkills: ['Explainable AI', 'Python'],
    prerequisites: ['WIA2003 Database', 'WIA3002 Academic Project I'],
    tools: ['React.js', 'Python', 'Chart.js'],
    description:
      'Create a dashboard that explains how preference ranking, skills, courses, and quota influence allocation suggestions.',
    outcome:
      'Interactive allocation explanation screens for coordinators and supervisors.',
    suitability: 88,
    demand: 19,
    collaborators: ['FSKTM Academic Project Committee'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2406',
    title: 'AI Chatbot Assistant for FYP Application Support',
    supervisor: 'Dr. Farah Nabilah',
    area: 'Artificial Intelligence',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['React', 'NLP', 'Python'],
    preferredSkills: ['Chatbot Design', 'FastAPI', 'MySQL'],
    prerequisites: ['WIA1006 Machine Learning', 'WIA2001 Software Engineering'],
    tools: ['React.js', 'Python', 'FastAPI', 'MySQL'],
    description:
      'Develop an AI chatbot that helps students and lecturers ask questions about FYP procedures, ranking, project status, and matching results.',
    outcome:
      'A chatbot interface that provides FYP-related guidance and explains system information clearly.',
    suitability: 89,
    demand: 15,
    collaborators: ['UM Student Services Unit'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2407',
    title: 'Duplicate FYP Title Detection System Using Text Similarity',
    supervisor: 'Dr. Mohd Hafiz',
    area: 'Natural Language Processing',
    status: 'Open',
    quota: 2,
    allocated: 1,
    requiredSkills: ['Python', 'NLP', 'Text Similarity'],
    preferredSkills: ['Sentence-BERT', 'Data Processing', 'React'],
    prerequisites: ['WIA1006 Machine Learning'],
    tools: ['Python', 'React.js', 'MySQL', 'Sentence Embeddings'],
    description:
      'Build a system that detects duplicate or similar FYP titles from current and previous semesters before publication.',
    outcome:
      'A title review tool that supports coordinators in identifying similar project titles.',
    suitability: 86,
    demand: 12,
    collaborators: ['FSKTM Knowledge Management Team'],
    duplicateRisk: 'Medium',
  },
  {
    id: 'FYP-2408',
    title: 'Supervisor Workload and FYP Quota Monitoring Dashboard',
    supervisor: 'Assoc. Prof. Dr. Liyana',
    area: 'Dashboard Analytics',
    status: 'Open',
    quota: 3,
    allocated: 1,
    requiredSkills: ['React', 'Data Visualization', 'Database Design'],
    preferredSkills: ['Chart.js', 'UI/UX', 'Analytics'],
    prerequisites: ['WIA2003 Database', 'WIA2001 Software Engineering'],
    tools: ['React.js', 'Chart.js', 'MySQL'],
    description:
      'Create a dashboard that helps coordinators monitor supervisor quota, student demand, project availability, and allocation progress.',
    outcome:
      'A clean analytics dashboard for tracking FYP allocation progress and supervisor workload.',
    suitability: 92,
    demand: 20,
    collaborators: ['Faculty Administration Office'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2409',
    title: 'Student-Proposed FYP Title Review and Revision Platform',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    area: 'Software Engineering',
    status: 'Closing Soon',
    quota: 2,
    allocated: 0,
    requiredSkills: ['React', 'Workflow Design', 'Requirement Analysis'],
    preferredSkills: ['UI/UX', 'Agile', 'MySQL'],
    prerequisites: ['WIA2001 Software Engineering'],
    tools: ['React.js', 'FastAPI', 'MySQL'],
    description:
      'Develop a structured workflow for students to submit their own FYP proposals and receive supervisor or collaborator feedback.',
    outcome:
      'A proposal review platform with approval, rejection, revision request, and feedback tracking features.',
    suitability: 90,
    demand: 14,
    collaborators: ['FSKTM ilMiah Committee'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2410',
    title: 'Centralized Notification System for FYP Deadlines and Application Status',
    supervisor: 'Dr. Hannyzzura',
    area: 'Communication Systems',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['React', 'Notification Design', 'Database'],
    preferredSkills: ['Email Integration', 'User Interface Design', 'System Testing'],
    prerequisites: ['WIA2001 Software Engineering', 'WIA3006 Software Testing'],
    tools: ['React.js', 'Node.js', 'MySQL'],
    description:
      'Build a notification module that reminds students, lecturers, and coordinators about deadlines, application updates, and allocation results.',
    outcome:
      'A notification and reminder interface that improves communication and reduces missed deadlines.',
    suitability: 83,
    demand: 10,
    collaborators: ['UM Digital Office'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2411',
    title: 'Network Service Monitoring System for Academic Laboratories',
    supervisor: 'Dr. Chan Mei Ling',
    area: 'Computer System & Network',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['Networking', 'Dashboard', 'Database'],
    preferredSkills: ['React', 'System Monitoring', 'API Integration'],
    prerequisites: ['WIA2003 Database', 'WIA2001 Software Engineering'],
    tools: ['React.js', 'Node.js', 'MySQL'],
    description:
      'Develop a monitoring system that helps laboratory administrators track network service status, device availability, and basic incident reports in one dashboard.',
    outcome:
      'A working network monitoring dashboard with service status, issue history, and notification-ready interface.',
    suitability: 82,
    demand: 9,
    collaborators: ['FSKTM Technical Support Unit'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2412',
    title: 'FYP Notification and Audit Trail Management System',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    area: 'Information System',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['Information System', 'Database', 'React'],
    preferredSkills: ['Notification Design', 'Audit Trail', 'Software Testing'],
    prerequisites: ['WIA2003 Database', 'WIA3006 Software Testing'],
    tools: ['React.js', 'FastAPI', 'MySQL'],
    description:
      'Build an information system module that records important FYP actions and sends clear reminders for title submission, ranking, review, and allocation deadlines.',
    outcome:
      'A notification and audit trail interface that improves traceability and reduces missed FYP actions.',
    suitability: 87,
    demand: 13,
    collaborators: ['FSKTM Academic Project Committee'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2413',
    title: 'Academic Project Repository and Document Management System',
    supervisor: 'Assoc. Prof. Dr. Liyana',
    area: 'Information System',
    status: 'Open',
    quota: 3,
    allocated: 1,
    requiredSkills: ['Database Design', 'Document Management', 'React'],
    preferredSkills: ['Access Control', 'Search Function', 'UI/UX'],
    prerequisites: ['WIA2003 Database'],
    tools: ['React.js', 'MySQL', 'Cloud Storage'],
    description:
      'Create a repository for managing FYP documents, proposal files, supporting materials, and project records with structured search and access control.',
    outcome:
      'A document repository interface for students, supervisors, and coordinators to store and retrieve FYP-related files.',
    suitability: 85,
    demand: 16,
    collaborators: ['UM Digital Office'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2414',
    title: 'Interactive FYP Showcase Portfolio Website',
    supervisor: 'Dr. Farah Nabilah',
    area: 'Multimedia',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['Web Design', 'Multimedia', 'React'],
    preferredSkills: ['Animation', 'UI/UX', 'Responsive Design'],
    prerequisites: ['WIA2001 Software Engineering'],
    tools: ['React.js', 'CSS', 'Figma'],
    description:
      'Design an interactive multimedia website for students to showcase FYP outcomes, project posters, demo videos, screenshots, and final deliverables.',
    outcome:
      'A modern showcase portal that presents student FYP work in a professional and interactive format.',
    suitability: 80,
    demand: 10,
    collaborators: ['FSKTM Media Unit'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2415',
    title: 'AR Campus Tour and FYP Showcase System',
    supervisor: 'Dr. Hannyzzura',
    area: 'Multimedia',
    status: 'Closing Soon',
    quota: 2,
    allocated: 1,
    requiredSkills: ['AR', 'Unity', 'Multimedia'],
    preferredSkills: ['3D Design', 'Mobile App', 'UI/UX'],
    prerequisites: ['WIA2001 Software Engineering'],
    tools: ['Unity', 'React.js', 'Blender'],
    description:
      'Develop an augmented reality experience that allows users to explore faculty spaces and view selected FYP showcases through interactive multimedia content.',
    outcome:
      'An AR-based prototype with campus information, FYP showcase cards, and interactive multimedia display.',
    suitability: 79,
    demand: 7,
    collaborators: ['FSKTM Media Unit'],
    duplicateRisk: 'Low',
  },
  {
    id: 'FYP-2416',
    title: 'Multimedia Learning Module for Software Engineering Concepts',
    supervisor: 'Dr. Lim Wei Han',
    area: 'Multimedia',
    status: 'Open',
    quota: 2,
    allocated: 0,
    requiredSkills: ['Multimedia Design', 'Web Development', 'Content Design'],
    preferredSkills: ['Animation', 'Interactive Quiz', 'React'],
    prerequisites: ['WIA2001 Software Engineering'],
    tools: ['React.js', 'Figma', 'CSS Animation'],
    description:
      'Create an interactive learning module that explains software engineering concepts using visual content, short activities, and multimedia-based examples.',
    outcome:
      'A multimedia learning prototype with lesson pages, simple animations, and interactive self-check activities.',
    suitability: 81,
    demand: 12,
    collaborators: ['Teaching and Learning Innovation Unit'],
    duplicateRisk: 'Low',
  },

];

export const studentProfile = {
  name: 'Low En Dong',
  matricNo: '23052865',
  programme: 'Bachelor of Software Engineering',
  faculty: 'Faculty of Computer Science and Information Technology',
  cgpa: '3.72',
  email: 'lowendong@siswa.um.edu.my',
  skills: ['React.js', 'Python', 'FastAPI', 'MySQL', 'UI/UX Design', 'Software Testing'],
  interests: ['AI Matching', 'Academic System', 'Dashboard', 'Automation'],
  courses: ['Database', 'Software Engineering', 'Machine Learning', 'Software Testing'],
  extractedSummary:
    'Student has strong web development background with React.js, Python backend exposure, MySQL database experience, and interest in AI-assisted academic management systems.',
  documents: [
    { name: 'CV_LowEnDong.pdf', type: 'CV', status: 'Verified', size: '1.8 MB' },
    { name: 'Transcript_UM.pdf', type: 'Transcript', status: 'Verified', size: '2.4 MB' },
    { name: 'Portfolio.pdf', type: 'Portfolio', status: 'Pending Review', size: '3.1 MB' },
  ],
};

export const rankingList = [
  { rank: 1, projectId: 'FYP-2402', title: 'Centralized FYP Title Review and Allocation Portal', score: 96 },
  { rank: 2, projectId: 'FYP-2401', title: 'AI-Based Student Project Recommendation System', score: 91 },
  { rank: 3, projectId: 'FYP-2405', title: 'Explainable Matching Dashboard for Student-Project Allocation', score: 88 },
];

export const applications = [
  {
    id: 'APP-1001',
    title: 'Centralized FYP Title Review and Allocation Portal',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    status: 'Submitted',
    submittedAt: '10 May 2026',
    nextStep: 'Waiting for matching review',
    score: 96,
  },
  {
    id: 'APP-1002',
    title: 'AI-Based Student Project Recommendation System',
    supervisor: 'Dr. Asmiza Abdul Sani',
    status: 'Under Review',
    submittedAt: '10 May 2026',
    nextStep: 'Lecturer reviewing AI summary',
    score: 91,
  },
];

export const lecturerProjects = [
  {
    id: 'LP-01',
    title: 'AI-Based Student Project Recommendation System',
    status: 'Open',
    quota: 2,
    applicants: 18,
    shortlisted: 5,
    avgScore: 86,
  },
  {
    id: 'LP-02',
    title: 'Secure Document Upload and AI Profile Extraction for FYP Applications',
    status: 'Pending Review',
    quota: 2,
    applicants: 11,
    shortlisted: 3,
    avgScore: 79,
  },
  {
    id: 'LP-03',
    title: 'Explainable Matching Dashboard for Student-Project Allocation',
    status: 'Full',
    quota: 2,
    applicants: 19,
    shortlisted: 2,
    avgScore: 88,
  },
];

export const applicants = [
  {
    id: 'S-001',
    name: 'Low En Dong',
    programme: 'Software Engineering',
    cgpa: 3.72,
    firstChoice: 'Centralized FYP Title Review and Allocation Portal',
    skills: ['React.js', 'Python', 'MySQL'],
    suitability: 96,
    status: 'Suggested Match',
    summary:
      'Strong match because the student has React.js, Python, MySQL, UI design, and system analysis experience relevant to the project.',
  },
  {
    id: 'S-002',
    name: 'Nur Aina',
    programme: 'Artificial Intelligence',
    cgpa: 3.81,
    firstChoice: 'AI-Based Student Project Recommendation System',
    skills: ['Python', 'NLP', 'Machine Learning'],
    suitability: 93,
    status: 'Under Review',
    summary:
      'Good technical fit for AI-based suitability analysis, especially in NLP and machine learning tasks.',
  },
  {
    id: 'S-003',
    name: 'Tan Kai Ming',
    programme: 'Data Science',
    cgpa: 3.56,
    firstChoice: 'Explainable Matching Dashboard for Student-Project Allocation',
    skills: ['Visualization', 'Python', 'Analytics'],
    suitability: 87,
    status: 'Reserve',
    summary:
      'Suitable for dashboard and analytics work but has weaker frontend experience compared with top candidates.',
  },
];

export const pendingTitles = [
  {
    id: 'REV-01',
    title: 'Centralized FYP Title Review and Allocation Portal',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    submittedAt: '12 May 2026',
    duplicateRisk: 'Medium',
    similarity: 42,
    status: 'Needs Review',
    slotsFilled: 0,
    totalStudents: 2,
    requiredSkills: 'React, Python, MySQL',
    preferredSkills: 'FastAPI, NLP, UI/UX',
    potentialCollaborator: 'FSKTM iLMIAH Committee',
    tools: 'React.js, Flask, MySQL',
    prerequisiteCourses: 'Database, Software Engineering',
    projectDescription:
      'This project focuses on improving FYP title management, student application tracking, suitability analysis, and allocation review in a centralized academic platform.',
    expectedOutcome:
      'A working web-based prototype with project listing, ranking, student review, dashboard, and allocation support features.',
  },
  {
    id: 'REV-02',
    title: 'AI-Powered Project Matching for Undergraduate Students',
    supervisor: 'Dr. Asmiza Abdul Sani',
    submittedAt: '13 May 2026',
    duplicateRisk: 'Low',
    similarity: 18,
    status: 'Ready to Approve',
    slotsFilled: 1,
    totalStudents: 2,
    requiredSkills: 'Python, Machine Learning, Database',
    preferredSkills: 'NLP, Data Analysis, UI/UX',
    potentialCollaborator: 'FSKTM Academic Office',
    tools: 'Python, FastAPI, React.js',
    prerequisiteCourses: 'Artificial Intelligence, Software Engineering',
    projectDescription:
      'This project proposes an AI-assisted system to match students with lecturer-posted FYP titles based on profile data, ranked preferences, and suitability analysis.',
    expectedOutcome:
      'A prototype that produces suggested student-project matches with explainable scoring and coordinator-friendly review support.',
  },
  {
    id: 'REV-03',
    title: 'Student Proposal and Collaborator Feedback Management System',
    supervisor: 'Dr. Hannyzzura',
    submittedAt: '14 May 2026',
    duplicateRisk: 'Low',
    similarity: 21,
    status: 'Ready to Approve',
    slotsFilled: 0,
    totalStudents: 2,
    requiredSkills: 'Web Development, Database Design',
    preferredSkills: 'UI/UX, Notification System',
    potentialCollaborator: 'Industry Partner / Viva Panel',
    tools: 'React.js, Node.js, MySQL',
    prerequisiteCourses: 'Software Engineering, Human Computer Interaction',
    projectDescription:
      'This project supports student-proposed titles, collaborator review, feedback recording, and progress communication in one centralized web platform.',
    expectedOutcome:
      'A prototype for proposal review and collaborator feedback workflow with messaging and decision tracking features.',
  },
];

export const deadlines = [
  { label: 'Lecturer Title Submission', date: '20 May 2026', status: 'Upcoming', progress: 68 },
  { label: 'Coordinator Title Review', date: '24 May 2026', status: 'Upcoming', progress: 41 },
  { label: 'Student Ranking Deadline', date: '31 May 2026', status: 'Upcoming', progress: 24 },
  { label: 'Lecturer Allocation Review', date: '07 Jun 2026', status: 'Upcoming', progress: 11 },
];

export const proposals = [
  {
    id: 'PROP-01',
    title: 'Smart FYP Collaboration Portal with Industry Feedback',
    student: 'Low En Dong',
    supervisor: 'Dr. Asmiza Abdul Sani',
    collaborator: 'InnovateX Solutions',
    status: 'Revision Requested',
    score: 82,
    feedback:
      'The idea is useful, but the scope should clearly define collaborator roles, feedback timeline, and project deliverables.',
  },
  {
    id: 'PROP-02',
    title: 'AI Assistant for FYP Requirement Checking',
    student: 'Nur Aina',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    collaborator: 'UM Digital Office',
    status: 'Under Collaborator Review',
    score: 89,
    feedback: 'Potentially strong project. Need more detail on verified data sources and chatbot response control.',
  },
];

export const matchingResults = [
  {
    student: 'Low En Dong',
    suggestedProject: 'Centralized FYP Title Review and Allocation Portal',
    supervisor: 'Dr. Nur Nasuha Binti Mohd Daud',
    preferenceRank: 1,
    score: 96,
    quota: '2 / 3',
    decision: 'Suggested',
  },
  {
    student: 'Nur Aina',
    suggestedProject: 'AI-Based Student Project Recommendation System',
    supervisor: 'Dr. Asmiza Abdul Sani',
    preferenceRank: 1,
    score: 93,
    quota: '1 / 2',
    decision: 'Suggested',
  },
  {
    student: 'Tan Kai Ming',
    suggestedProject: 'Explainable Matching Dashboard for Student-Project Allocation',
    supervisor: 'Dr. Lim Wei Han',
    preferenceRank: 2,
    score: 87,
    quota: '2 / 2',
    decision: 'Waitlist',
  },
  {
    student: 'Aisyah Rahman',
    suggestedProject: 'Secure Document Upload and AI Profile Extraction for FYP Applications',
    supervisor: 'Assoc. Prof. Dr. Liyana',
    preferenceRank: 3,
    score: 80,
    quota: '1 / 2',
    decision: 'Suggested',
  },
];


export const proposalLecturers = [
  {
    id: 'lec-asmiza',
    name: 'Dr. Asmiza Abdul Sani',
    initials: 'AA',
    department: 'Department of Software Engineering',
    field: 'Software Engineering',
    email: 'asmiza@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts student-proposed titles related to academic management systems, allocation workflow, decision support, and web-based information systems.',
    expectedLevel:
      'The proposal must include a clear problem, user workflow, database design, system modules, evaluation plan, and a realistic implementation scope for FYP.',
    submissions: [
      { studentName: 'Nur Aina', title: 'Online Consultation Booking System for Academic Advisors', submittedOn: '12 May 2026, 9:20 AM', status: 'Under Review' },
      { studentName: 'Tan Kai Ming', title: 'Student Activity Tracking Portal with Analytics Dashboard', submittedOn: '13 May 2026, 11:10 AM', status: 'Pending' },
      { studentName: 'Chloe Wong', title: 'Academic Project Allocation Report Generator', submittedOn: '15 May 2026, 2:40 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-nasuha',
    name: 'Dr. Nur Nasuha Binti Mohd Daud',
    initials: 'NN',
    department: 'Department of Software Engineering',
    field: 'Software Engineering',
    email: 'nurnasuha@um.edu.my',
    proposalQuota: 3,
    acceptedScope:
      'Accepts proposals related to FYP process improvement, ilMiah-style academic systems, collaborator workflow, student application tracking, and requirements engineering.',
    expectedLevel:
      'The title should solve a real academic process issue and include stakeholder needs, workflow rules, UI design, database structure, and testing plan.',
    submissions: [
      { studentName: 'Aisyah Rahman', title: 'Collaborator Feedback Management Portal for Academic Projects', submittedOn: '11 May 2026, 2:15 PM', status: 'Under Review' },
      { studentName: 'Lim Jia En', title: 'Academic Project Notification and Reminder System', submittedOn: '14 May 2026, 10:40 AM', status: 'Pending' },
      { studentName: 'Farid Azmi', title: 'Student Proposal Revision Tracking System', submittedOn: '15 May 2026, 9:35 AM', status: 'Pending' },
      { studentName: 'Wong Mei Xin', title: 'FYP Collaborator Contact Management Portal', submittedOn: '16 May 2026, 10:10 AM', status: 'Under Review' },
    ],
  },
  {
    id: 'lec-hannyzzura',
    name: 'Dr. Hannyzzura',
    initials: 'HY',
    department: 'Department of Software Engineering',
    field: 'Software Engineering',
    email: 'hannyzzura@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts project ideas related to software testing, quality assurance, system validation, user acceptance testing, and academic process automation.',
    expectedLevel:
      'The proposal should show testable requirements, clear user roles, practical system boundaries, and measurable evaluation criteria.',
    submissions: [
      { studentName: 'Muhammad Irfan', title: 'Automated Test Case Management System for Student Projects', submittedOn: '13 May 2026, 4:30 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-chan',
    name: 'Dr. Chan Mei Ling',
    initials: 'CL',
    department: 'Department of Computer System and Technology',
    field: 'Computer System & Network',
    email: 'chanml@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts proposals related to network monitoring, server status dashboards, computer laboratory management, IoT infrastructure, and system administration tools.',
    expectedLevel:
      'The project should include a working prototype, network/service data flow, basic security consideration, and clear monitoring or reporting function.',
    submissions: [
      { studentName: 'Wong Jun Hao', title: 'Laboratory Network Device Monitoring Dashboard', submittedOn: '12 May 2026, 3:45 PM', status: 'Under Review' },
    ],
  },
  {
    id: 'lec-azman',
    name: 'Dr. Azman Hassan',
    initials: 'AZ',
    department: 'Department of Computer System and Technology',
    field: 'Computer System & Network',
    email: 'azman@um.edu.my',
    proposalQuota: 1,
    acceptedScope:
      'Accepts proposals related to cloud deployment, API reliability, authentication, system performance, and infrastructure support for web applications.',
    expectedLevel:
      'The proposed title should include deployment architecture, performance or security concerns, and a practical implementation plan.',
    submissions: [
      { studentName: 'Teoh Xin Yi', title: 'Cloud-Based Log Monitoring System for Student Web Applications', submittedOn: '15 May 2026, 8:55 AM', status: 'Pending' },
      { studentName: 'Harith Zain', title: 'Secure API Deployment Monitor for Student Projects', submittedOn: '16 May 2026, 1:15 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-farah',
    name: 'Dr. Farah Nabilah',
    initials: 'FN',
    department: 'Department of Artificial Intelligence',
    field: 'Artificial Intelligence',
    email: 'farahnabilah@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts proposals related to AI chatbot, recommendation system, NLP, explainable AI, student support automation, and machine learning-assisted decision support.',
    expectedLevel:
      'The project must define data source, model or rule-based approach, evaluation method, limitation, and how users verify AI output.',
    submissions: [
      { studentName: 'Kavitha Devi', title: 'Explainable Course Recommendation Chatbot for Undergraduate Students', submittedOn: '10 May 2026, 1:35 PM', status: 'Under Review' },
      { studentName: 'Chen Zi Xuan', title: 'AI-Based Skill Extraction from Student Portfolio Documents', submittedOn: '14 May 2026, 5:05 PM', status: 'Pending' },
      { studentName: 'Jason Lee', title: 'AI Assistant for Academic Project FAQ Support', submittedOn: '15 May 2026, 6:10 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-hafiz',
    name: 'Dr. Mohd Hafiz',
    initials: 'MH',
    department: 'Department of Artificial Intelligence',
    field: 'Artificial Intelligence',
    email: 'hafiz@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts title ideas in text similarity, document analysis, duplicate detection, semantic search, and AI-assisted academic information processing.',
    expectedLevel:
      'The proposal should include dataset source, similarity method, comparison baseline, system interface, and validation plan.',
    submissions: [
      { studentName: 'Nadia Sofea', title: 'Semantic Similarity Checker for Academic Project Titles', submittedOn: '12 May 2026, 12:00 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-lim',
    name: 'Dr. Lim Wei Han',
    initials: 'LW',
    department: 'Department of Information Systems',
    field: 'Information System',
    email: 'limweihan@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts proposals related to dashboard analytics, decision support systems, reporting systems, workflow tracking, and information management platforms.',
    expectedLevel:
      'The title should have clear data entities, dashboard metrics, workflow rules, and a practical prototype suitable for real users.',
    submissions: [
      { studentName: 'Liew Hui Min', title: 'Decision Support Dashboard for Academic Workload Planning', submittedOn: '11 May 2026, 10:25 AM', status: 'Under Review' },
    ],
  },
  {
    id: 'lec-liyana',
    name: 'Assoc. Prof. Dr. Liyana',
    initials: 'LY',
    department: 'Department of Information Systems',
    field: 'Information System',
    email: 'liyana@um.edu.my',
    proposalQuota: 3,
    acceptedScope:
      'Accepts proposals related to document management, secure upload, audit trail, data processing, and information governance for academic systems.',
    expectedLevel:
      'The proposal should include user roles, validation rules, privacy or security consideration, data model, and system testing plan.',
    submissions: [
      { studentName: 'Amir Hakim', title: 'Secure Document Submission Portal for Academic Records', submittedOn: '09 May 2026, 9:00 AM', status: 'Under Review' },
      { studentName: 'Sara Lim', title: 'Audit Trail System for Academic Approval Workflow', submittedOn: '13 May 2026, 1:20 PM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-multimedia1',
    name: 'Dr. Melisa Tan',
    initials: 'MT',
    department: 'Department of Multimedia',
    field: 'Multimedia',
    email: 'melisa@um.edu.my',
    proposalQuota: 2,
    acceptedScope:
      'Accepts proposals related to interactive learning systems, UI/UX design, educational multimedia, visualization, and student engagement platforms.',
    expectedLevel:
      'The proposed project must include interaction design, user flow, prototype implementation, and usability evaluation.',
    submissions: [
      { studentName: 'Ong Wei Jie', title: 'Interactive FYP Briefing Portal with Visual Guidance', submittedOn: '15 May 2026, 11:45 AM', status: 'Pending' },
    ],
  },
  {
    id: 'lec-multimedia2',
    name: 'Dr. Raymond Lee',
    initials: 'RL',
    department: 'Department of Multimedia',
    field: 'Multimedia',
    email: 'raymondlee@um.edu.my',
    proposalQuota: 1,
    acceptedScope:
      'Accepts proposals related to web-based visualization, student experience design, digital content management, and multimedia-supported academic workflow.',
    expectedLevel:
      'The project should include a polished interface, clear information architecture, and user-based evaluation.',
    submissions: [
      { studentName: 'Grace Tan', title: 'Visual Project Briefing Board for FYP Students', submittedOn: '16 May 2026, 11:20 AM', status: 'Pending' },
      { studentName: 'Adam Wong', title: 'Interactive Academic Calendar Reminder Interface', submittedOn: '16 May 2026, 2:05 PM', status: 'Under Review' },
    ],
  },
];

export const messages = [
  {
    from: 'Dr. Asmiza Abdul Sani',
    role: 'Supervisor',
    subject: 'Please refine your project scope',
    body: 'Your proposal is suitable, but please make the AI explanation and coordinator review workflow clearer before final review.',
    time: 'Today, 9:10 AM',
    unread: true,
  },
  {
    from: 'FYP Coordinator',
    role: 'Coordinator',
    subject: 'Student ranking deadline reminder',
    body: 'Please submit your ranked FYP preferences before 31 May 2026. Late submissions may not be considered in the first allocation round.',
    time: 'Yesterday, 4:35 PM',
    unread: false,
  },
  {
    from: 'InnovateX Solutions',
    role: 'Collaborator',
    subject: 'Feedback on collaborator communication module',
    body: 'The collaboration module should include a clear feedback status and one place to track supervisor-collaborator discussion.',
    time: '14 May 2026',
    unread: false,
  },
];

export const users = [
  { name: 'Low En Dong', email: 'lowendong@siswa.um.edu.my', role: 'Student', status: 'Active' },
  { name: 'Dr. Asmiza Abdul Sani', email: 'asmiza@um.edu.my', role: 'Lecturer', status: 'Active' },
  { name: 'Dr. Nur Nasuha Binti Mohd Daud', email: 'nurnasuha@um.edu.my', role: 'Coordinator', status: 'Active' },
  { name: 'InnovateX Solutions', email: 'contact@innovatex.my', role: 'Collaborator', status: 'Pending Verification' },
];

export const auditLog = [
  { action: 'Ranking submitted', actor: 'Low En Dong', date: '10 May 2026', module: 'Student Ranking' },
  { action: 'Title sent for review', actor: 'Dr. Asmiza Abdul Sani', date: '12 May 2026', module: 'Lecturer Project Management' },
  { action: 'Duplicate check generated', actor: 'AI Agent', date: '13 May 2026', module: 'Coordinator Review' },
  { action: 'Proposal feedback added', actor: 'InnovateX Solutions', date: '14 May 2026', module: 'Collaborator Management' },
];
