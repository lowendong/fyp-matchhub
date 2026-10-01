import { Card } from './UI.jsx';

export const projectDepartments = ['Software Engineering', 'Computer System & Network', 'Artificial Intelligence', 'Information System', 'Multimedia'];

export function departmentCategory(value) {
  const name = String(value || '').trim().toLowerCase().replace(/^department of\s+/, '');
  return projectDepartments.find(department => {
    if (department === 'Computer System & Network') return name.includes('computer system') || name.includes('network');
    return name.includes(department.toLowerCase());
  }) || 'Department not set';
}

export function ProjectCategoryIcon({ category }) {
  const icons = {
    'Software Engineering': <><rect x="5" y="3" width="5" height="26" rx="1.5" /><rect x="13" y="3" width="5" height="26" rx="1.5" /><rect x="22" y="3" width="5" height="26" rx="1.5" transform="rotate(-18 24.5 16)" opacity="0.45" /></>,
    'Computer System & Network': <><rect x="4" y="4" width="11" height="11" rx="2.5" /><rect x="18" y="4" width="11" height="11" rx="2.5" opacity="0.35" /><rect x="4" y="18" width="11" height="11" rx="2.5" opacity="0.35" /><rect x="18" y="18" width="11" height="11" rx="2.5" /></>,
    'Artificial Intelligence': <><rect x="3" y="17" width="4.5" height="12" rx="2.25" /><rect x="10.5" y="10" width="4.5" height="19" rx="2.25" /><rect x="18" y="3" width="4.5" height="26" rx="2.25" opacity="0.35" /><rect x="25.5" y="13" width="4.5" height="16" rx="2.25" /></>,
    'Information System': <><path d="M16 2 29 5v10c0 8-6 12-13 16C9 27 3 23 3 15V5Z" opacity="0.3" /><path d="m11 15 3.5 3.5 7-7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></>,
    'Multimedia': <><rect x="3" y="2" width="26" height="28" rx="3" opacity="0.3" /><path d="m13 11 7 5-7 5Z" /><g fill="white"><rect x="5.5" y="5" width="3" height="3" rx="0.7" /><rect x="5.5" y="11.5" width="3" height="3" rx="0.7" /><rect x="5.5" y="18" width="3" height="3" rx="0.7" /><rect x="5.5" y="24.5" width="3" height="3" rx="0.7" /><rect x="23.5" y="5" width="3" height="3" rx="0.7" /><rect x="23.5" y="11.5" width="3" height="3" rx="0.7" /><rect x="23.5" y="18" width="3" height="3" rx="0.7" /><rect x="23.5" y="24.5" width="3" height="3" rx="0.7" /></g></>,
  };
  return <svg className="project-category-symbol" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" focusable="false">{icons[category] || <path d="M5 4h22v24H5Z M10 10h12M10 16h12M10 22h7" fill="none" stroke="currentColor" strokeWidth="2" />}</svg>;
}

export function DepartmentTabs({ selected, onChange, includeUnassigned = false }) {
  const departments = includeUnassigned ? [...projectDepartments, 'Department not set'] : projectDepartments;
  return <Card className="project-category-card coordinator-department-tabs" role="group" aria-label="Lecturer departments">
    {departments.map(department => <button type="button" key={department}
      className={`project-category-item${selected === department ? ' active' : ''}`}
      aria-pressed={selected === department} onClick={() => onChange(department)}>
      <span className="category-icon project-category-icon"><ProjectCategoryIcon category={department} /></span>
      <strong>{department}</strong>
    </button>)}
  </Card>;
}
