function splitItems(value) {
  return String(value || '').split(/[,;\n]/).map(item => item.trim()).filter(Boolean);
}

export default function SubmittedTitleDetails({ project, allocated = 0 }) {
  const requiredSkills = splitItems(project.requiredSkills);
  const preferredSkills = splitItems(project.preferredSkills);
  const prerequisites = splitItems(project.prerequisiteCourses);
  const tools = splitItems(project.tools);

  return <div className="submitted-title-details">
    <section className="submitted-title-panel submitted-title-name-panel">
      <span className="submitted-title-label">Project title</span>
      <h2>{project.title || '—'}</h2>
    </section>
    <div className="submitted-title-summary-grid">
      <section className="submitted-title-panel">
        <h3>No of Student</h3>
        <p className="submitted-title-count">{allocated} / {project.quota}</p>
      </section>
      <section className="submitted-title-panel">
        <h3>Potential collaborator</h3>
        <p>{project.potentialCollaborator || '—'}</p>
      </section>
    </div>
    <div className="submitted-title-attribute-grid">
      <section className="submitted-title-panel">
        <h3>Required skills</h3>
        <div className="submitted-title-tags required">
          {requiredSkills.length ? requiredSkills.map(item => <span key={item}>{item}</span>) : <span className="empty-value">—</span>}
        </div>
      </section>
      <section className="submitted-title-panel">
        <h3>Preferred skills</h3>
        <div className="submitted-title-tags preferred">
          {preferredSkills.length ? preferredSkills.map(item => <span key={item}>{item}</span>) : <span className="empty-value">—</span>}
        </div>
      </section>
      <section className="submitted-title-panel">
        <h3>Prerequisite courses</h3>
        {prerequisites.length ? <ul>{prerequisites.map(item => <li key={item}>{item}</li>)}</ul> : <p>—</p>}
      </section>
      <section className="submitted-title-panel">
        <h3>Tools</h3>
        {tools.length ? <ul>{tools.map(item => <li key={item}>{item}</li>)}</ul> : <p>—</p>}
      </section>
    </div>
    <section className="submitted-title-panel submitted-title-narrative">
      <h3>Description</h3>
      <p>{project.description || '—'}</p>
    </section>
    <section className="submitted-title-panel submitted-title-narrative">
      <h3>Expected outcome</h3>
      <p>{project.expectedOutcome || '—'}</p>
    </section>
  </div>;
}
