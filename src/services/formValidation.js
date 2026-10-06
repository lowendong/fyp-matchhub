export function getFieldValidationMessage(control, label = 'This field') {
  const name = typeof label === 'string' ? label.replace(/\s*\*\s*$/, '').trim() : 'This field';
  const validity = control.validity;
  if (validity.valueMissing) {
    if (control.type === 'checkbox') return 'Please tick this box to continue.';
    if (control.type === 'file') return 'Please choose a file.';
    if (control.tagName === 'SELECT') return `Please select ${name.toLowerCase()}.`;
    return `${name} is required.`;
  }
  if (validity.typeMismatch && control.type === 'email') return 'Please enter a valid email address.';
  if (validity.typeMismatch && control.type === 'url') return 'Please enter a valid link, starting with https:// or http://.';
  if (validity.tooShort) return `Use at least ${control.minLength} characters.`;
  if (validity.tooLong) return `Use no more than ${control.maxLength} characters.`;
  if (validity.rangeUnderflow) return `Enter a value of ${control.min} or higher.`;
  if (validity.rangeOverflow) return `Enter a value of ${control.max} or lower.`;
  if (validity.stepMismatch) return control.step === '1' ? 'Please enter a whole number.' : 'Please enter a valid value.';
  if (validity.patternMismatch) return control.title || `Please enter a valid ${name.toLowerCase()}.`;
  if (validity.badInput) return control.type === 'number' ? 'Please enter a number.' : `Please enter a valid ${name.toLowerCase()}.`;
  return control.validationMessage || `Please check ${name.toLowerCase()}.`;
}

export function focusFirstInvalid(container = document) {
  requestAnimationFrame(() => {
    const scope = container?.current || container;
    const control = scope?.querySelector('input[aria-invalid="true"]:not(:disabled), select[aria-invalid="true"]:not(:disabled), textarea[aria-invalid="true"]:not(:disabled), button[aria-invalid="true"]:not(:disabled)');
    control?.focus();
  });
}

export function validateNativeFields(container) {
  const scope = container?.current || container;
  const controls = scope?.querySelectorAll('input, select, textarea') || [];
  let valid = true;
  for (const control of controls) if (!control.checkValidity()) valid = false;
  return valid;
}

export function getApiFieldErrors(error, fields) {
  if (!Array.isArray(error?.detail)) return {};
  const errors = {};
  for (const issue of error.detail) {
    const source = [...(issue.loc || [])].reverse().find(part => Object.hasOwn(fields, part));
    if (source === undefined) continue;
    const field = fields[source];
    if (!errors[field]) errors[field] = String(issue.msg || 'Please check this field.').replace(/^Value error, /, '');
  }
  return errors;
}
