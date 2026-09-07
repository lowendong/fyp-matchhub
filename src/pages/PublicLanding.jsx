import { projects } from '../data/mockData.js';
import { Badge, Card, ProgressBar } from '../components/UI.jsx';

export default function PublicLanding({ setCurrentPage, setActiveRole }) {
  const featured = projects.slice(0, 3);

  function openPortal(role, page) {
    setActiveRole(role);
    setCurrentPage(page);
  }

  return (
    <div className="public-page">
      <header className="public-nav">
        <div className="brand compact">
          <div className="brand-mark">F</div>
          <div>
            <strong>FYP MatchHub</strong>
            <span>Centralized FYP Allocation</span>
          </div>
        </div>
        <div className="public-links">
          <button onClick={() => openPortal('student', 'browse')}>Browse Titles</button>
          <button onClick={() => openPortal('lecturer', 'lecturerDashboard')}>Lecturer Portal</button>
          <button className="primary-btn" onClick={() => setCurrentPage('login')}>Sign In</button>
        </div>
      </header>

      <section className="hero-section">
        <div className="hero-copy">
          <Badge tone="blue">FSKTM Academic Project Platform</Badge>
          <h1>Manage FYP title selection, ranking, suitability analysis, and allocation in one place.</h1>
          <p>
            A professional web portal designed for students, supervisors, coordinators, and collaborators to make FYP allocation more organized, transparent, and fair.
          </p>
          <div className="hero-actions">
            <button className="primary-btn large" onClick={() => setCurrentPage('login')}>Enter Portal</button>
            <button className="secondary-btn large" onClick={() => openPortal('student', 'browse')}>View Available Titles</button>
          </div>
          <div className="hero-metrics">
            <div><strong>2</strong><span>Application pathways</span></div>
            <div><strong>5</strong><span>User roles</span></div>
            <div><strong>AI</strong><span>Suitability support</span></div>
          </div>
        </div>
        <Card className="hero-panel glass-card">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Current Allocation Cycle</p>
              <h2>Semester 2, 2025/2026</h2>
            </div>
            <Badge tone="green">Open</Badge>
          </div>
          <ProgressBar label="Title submission" value={68} />
          <ProgressBar label="Coordinator review" value={41} />
          <ProgressBar label="Student ranking" value={24} />
          <div className="workflow-preview">
            <span>Title Review</span>
            <span>Student Ranking</span>
            <span>AI Analysis</span>
            <span>Final Allocation</span>
          </div>
        </Card>
      </section>

      <section className="feature-grid public-section">
        {[
          ['Centralized Records', 'Manage project titles, applications, profile documents, reviews, and allocation decisions in a single platform.'],
          ['AI-Assisted Suitability', 'Summarize student background and explain why a student is suitable or less suitable for a title.'],
          ['Human Review First', 'Lecturers and coordinators remain responsible for the final academic decision.'],
          ['Collaborator Workflow', 'Support proposal feedback, collaborator contact, and status tracking in a structured space.'],
        ].map(([title, text]) => (
          <Card key={title} className="feature-card">
            <div className="feature-icon">◆</div>
            <h3>{title}</h3>
            <p>{text}</p>
          </Card>
        ))}
      </section>

      <section className="public-section">
        <div className="section-heading-center">
          <p className="eyebrow">Sample titles</p>
          <h2>Professional project browsing experience</h2>
        </div>
        <div className="project-grid">
          {featured.map((project) => (
            <Card key={project.id} className="project-card">
              <div className="card-topline">
                <Badge tone="green">{project.status}</Badge>
                <span>{project.id}</span>
              </div>
              <h3>{project.title}</h3>
              <p>{project.description}</p>
              <div className="tag-row">
                {project.requiredSkills.slice(0, 3).map((skill) => <span key={skill}>{skill}</span>)}
              </div>
              <div className="card-footer">
                <span>{project.supervisor}</span>
                <strong>{project.suitability}% fit</strong>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
