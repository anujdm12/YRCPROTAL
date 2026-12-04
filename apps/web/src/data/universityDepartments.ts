export const UNIVERSITY_DEPARTMENTS = [
  'Department of Commerce',
  'Department of Professional Accounting & Finance',
  'Department of Economics',
  'Department of Management',
  'Department of Professional Management Studies',
  'Department of Psychology',
  'Department of Media Studies',
  'Department of English',
  'Department of Social Sciences and Languages',
  'Department of Life Sciences',
  'Department of Forensic Science',
  'Department of Physical Sciences',
  'Department of Computer Applications',
  'Department of Computational Studies',
  'Department of Law',
];

export function departmentKey(name: string) {
  return name.trim().replace(/^department\s+of\s+/i, '').toLocaleLowerCase();
}
