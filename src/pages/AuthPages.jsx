import { useState } from 'react';
import { Field } from '../components/UI.jsx';
import { authApi, authStorage } from '../services/api.js';

const roleOptions = [
  { value: 'student', label: 'Student' },
  { value: 'lecturer', label: 'Lecturer' },
  { value: 'coordinator', label: 'FYP Coordinator' },
  { value: 'collaborator', label: 'Collaborator' },
];

const demoAccounts = {
  student: { email: 'student@siswa.um.edu.my', password: 'Student123!' },
  lecturer: { email: 'lecturer@um.edu.my', password: 'Lecturer123!' },
  coordinator: { email: 'coordinator@um.edu.my', password: 'Coordinator123!' },
  collaborator: { email: 'collaborator@example.com', password: 'Collaborator123!' },
  admin: { email: 'admin@um.edu.my', password: 'Admin123!' },
};

function EyeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="12"
        cy="12"
        r="3"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="M3 3L21 21"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M10.6 10.6A2 2 0 0 0 13.4 13.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M9.9 5.3A10.7 10.7 0 0 1 12 5c6.5 0 10.5 7 10.5 7a18.2 18.2 0 0 1-3.1 3.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.6 6.6C3.4 8.8 1.5 12 1.5 12S5.5 19 12 19a10.7 10.7 0 0 0 5.1-1.3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PasswordInput({
  value,
  onChange,
  placeholder,
  minLength,
  required = true,
}) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div className="password-input-wrapper">
      <input
        type={isVisible ? 'text' : 'password'}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        minLength={minLength}
        required={required}
      />

      <button
        type="button"
        className="password-eye-btn"
        onClick={() => setIsVisible((current) => !current)}
        aria-label={isVisible ? 'Hide password' : 'Show password'}
      >
        {isVisible ? <EyeIcon /> : <EyeOffIcon />}
      </button>
    </div>
  );
}

export default function AuthPages({ onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [loginForm, setLoginForm] = useState({
    email: '',
    password: '',
    role: 'student',
  });

  const [signupForm, setSignupForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    role: 'student',
    password: '',
    confirmPassword: '',
  });

  const [resetStep, setResetStep] = useState('email');
  const [resetForm, setResetForm] = useState({
    email: '',
    code: '',
    newPassword: '',
    confirmNewPassword: '',
  });

  function updateResetField(field, value) {
    setResetForm((current) => ({ ...current, [field]: value }));
  }

  const passwordsDoNotMatch =
    signupForm.confirmPassword.length > 0 && signupForm.password !== signupForm.confirmPassword;

  function updateLoginField(field, value) {
    setLoginForm((current) => ({ ...current, [field]: value }));
  }

  function updateSignupField(field, value) {
    setSignupForm((current) => ({ ...current, [field]: value }));
  }

  function clearStatus() {
  setError('');
  setMessage('');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function fillDemoAccount(role) {
  const demo = demoAccounts[role];
  if (!demo) return;
  setLoginForm({ ...demo, role });
  clearStatus();
}

function isStrongPassword(password) {
  return (
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

function getStrongPasswordMessage() {
  return 'Password must be at least 8 characters and include uppercase letter, lowercase letter, number, and special symbol.';
}

 async function handleLogin(event) {
  event.preventDefault();
  clearStatus();

  if (!loginForm.email.trim() || !loginForm.password.trim()) {
    setError('Please fill in your email and password.');
    return;
  }

  if (!isValidEmail(loginForm.email)) {
    setError('Please enter a valid email address.');
    return;
  }

  setIsLoading(true);

  try {
    const result = await authApi.login({
      email: loginForm.email,
      password: loginForm.password,
      role: loginForm.role,
    });
    authStorage.saveSession(result);
    onAuthSuccess(result.user);
  } catch (err) {
    setError(err.message || 'Login failed. Please check your email and password.');
  } finally {
    setIsLoading(false);
  }
}

  async function handleRegister(event) {
  event.preventDefault();
  clearStatus();

    if (
    !signupForm.firstName.trim() ||
    !signupForm.lastName.trim() ||
    !signupForm.email.trim() ||
    !signupForm.password.trim() ||
    !signupForm.confirmPassword.trim()
  ) {
    setError('Please fill in all required information.');
    return;
  }

  if (!isValidEmail(signupForm.email)) {
    setError('Please enter a valid email address.');
    return;
  }

  if (signupForm.password.length < 8) {
    setError('Password must be at least 8 characters.');
    return;
  }

  if (passwordsDoNotMatch) {
    setError('Passwords do not match.');
    return;
  }


  if (passwordsDoNotMatch) {
    setError('Passwords do not match.');
    return;
  }

  if (!isStrongPassword(signupForm.password)) {
  setError(getStrongPasswordMessage());
  return;
}

  setIsLoading(true);

  try {
    await authApi.register({
      first_name: signupForm.firstName,
      last_name: signupForm.lastName,
      email: signupForm.email,
      password: signupForm.password,
      role: signupForm.role,
    });

    setMessage('Account created successfully. Please log in with your email, password, and selected role.');

    setLoginForm({
      email: signupForm.email,
      password: '',
      role: signupForm.role,
    });

    setSignupForm({
      firstName: '',
      lastName: '',
      email: '',
      role: 'student',
      password: '',
      confirmPassword: '',
    });

    setMode('login');
  } catch (err) {
    setError(err.message || 'Account registration failed.');
  } finally {
    setIsLoading(false);
  }
}

  async function handlePasswordResetRequest(event) {
  event.preventDefault();
  clearStatus();

  if (!resetForm.email.trim()) {
    setError('Please enter your registered email address.');
    return;
  }

  if (!isValidEmail(resetForm.email)) {
    setError('Please enter a valid email address.');
    return;
  }

  setIsLoading(true);

  try {
    const result = await authApi.requestPasswordReset(resetForm.email);
    setMessage(result.message || 'Verification code sent.');
    setResetStep('code');
  } catch (err) {
    setError(err.message || 'Unable to send verification code.');
  } finally {
    setIsLoading(false);
  }
}

async function handlePasswordResetConfirm(event) {
  event.preventDefault();
  clearStatus();

  if (
    !resetForm.email.trim() ||
    !resetForm.code.trim() ||
    !resetForm.newPassword.trim() ||
    !resetForm.confirmNewPassword.trim()
  ) {
    setError('Please fill in all required fields.');
    return;
  }

  if (!isValidEmail(resetForm.email)) {
    setError('Please enter a valid email address.');
    return;
  }

  if (resetForm.code.length !== 6) {
    setError('Verification code must be 6 digits.');
    return;
  }

  if (resetForm.newPassword !== resetForm.confirmNewPassword) {
  setError('New password and confirm password do not match.');
  return;
}

if (!isStrongPassword(resetForm.newPassword)) {
  setError(getStrongPasswordMessage());
  return;
}

  setIsLoading(true);

  try {
    const result = await authApi.resetPassword({
      email: resetForm.email,
      code: resetForm.code,
      new_password: resetForm.newPassword,
      confirm_new_password: resetForm.confirmNewPassword,
    });

    setMessage(result.message || 'Password reset successfully.');
    setResetStep('email');
    setResetForm({
      email: '',
      code: '',
      newPassword: '',
      confirmNewPassword: '',
    });
  } catch (err) {
    setError(err.message || 'Unable to reset password.');
  } finally {
    setIsLoading(false);
  }
}

  return (
    <div className="auth-page simple-auth-page">
      <section className="auth-visual simple-auth-visual">
        <div className="institution-brand">
          <div className="um-mark">UM</div>
          <div>
            <strong>Universiti Malaya</strong>
            <span>Faculty of Computer Science and Information Technology</span>
          </div>
        </div>

        <div className="simple-auth-copy">
          <h1>FSKTM Ilmiah</h1>
          <p>
            Manage FYP title selection, student preferences, proposal review, and allocation
            progress in one organized academic platform.
          </p>
        </div>

        <div className="auth-keywords">
          <span>Title Selection</span>
          <span>Preference Ranking</span>
          <span>Allocation Review</span>
        </div>
      </section>

      <section className="auth-card simple-auth-card">
        <div className="auth-tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); clearStatus(); }}>Login</button>
          <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); clearStatus(); }}>Sign Up</button>
          <button type="button" className={mode === 'reset' ? 'active' : ''} onClick={() => { setMode('reset'); clearStatus(); }}>Forgot Password</button>
        </div>

        {error && <div className="auth-message error-message">{error}</div>}
        {message && <div className="auth-message success-message">{message}</div>}

        {mode === 'login' && (
          <form className="form-stack" onSubmit={handleLogin}noValidate>
            <div>
           
             
            </div>

            <Field label="Email address">
              <input
                type="email"
                placeholder="name@um.edu.my"
                value={loginForm.email}
                onChange={(event) => updateLoginField('email', event.target.value)}
                required
              />
            </Field>

            <Field label="Password">
             <PasswordInput
               placeholder="Enter your password"
               value={loginForm.password}
               onChange={(event) => updateLoginField('password', event.target.value)}
             />
            </Field>

            <Field label="Role">
             <select
              value={loginForm.role}
              onChange={(event) => {
               updateLoginField('role', event.target.value);
              }}
             >
              {roleOptions.map((role) => (
               <option key={role.value} value={role.value}>{role.label}</option>
              ))}
             </select>
            </Field>

            <button type="submit" className="primary-btn full" disabled={isLoading}>
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>

            
          </form>
        )}

        {mode === 'signup' && (
          <form className="form-stack" onSubmit={handleRegister}noValidate>
            <div>
              
              
            </div>

            <div className="form-grid compact-form-grid">
              <Field label="First name">
                <input
                  placeholder="First name"
                  value={signupForm.firstName}
                  onChange={(event) => updateSignupField('firstName', event.target.value)}
                  required
                />
              </Field>
              <Field label="Last name">
                <input
                  placeholder="Last name"
                  value={signupForm.lastName}
                  onChange={(event) => updateSignupField('lastName', event.target.value)}
                  required
                />
              </Field>
            </div>

            <Field label="UM email">
              <input
                type="email"
                placeholder="name@siswa.um.edu.my"
                value={signupForm.email}
                onChange={(event) => updateSignupField('email', event.target.value)}
                required
              />
            </Field>

            <Field label="Role">
              <select
                value={signupForm.role}
                onChange={(event) => updateSignupField('role', event.target.value)}
              >
                {roleOptions.map((role) => (
                  <option key={role.value} value={role.value}>{role.label}</option>
                ))}
              </select>
            </Field>

            <Field label="Password">
              <PasswordInput
                 placeholder="Example: Student123!"
                 value={signupForm.password}
                 onChange={(event) => updateSignupField('password', event.target.value)}
                 minLength={8}
              />
            </Field>

            <Field label="Confirm password">
              <PasswordInput
                 placeholder="Confirm password"
                 value={signupForm.confirmPassword}
                 onChange={(event) => updateSignupField('confirmPassword', event.target.value)}
              />
              {passwordsDoNotMatch && (
                 <small className="input-error">Passwords do not match.</small>
              )}
            </Field>

            <button type="submit" className="primary-btn full" disabled={passwordsDoNotMatch || isLoading}>
              {isLoading ? 'Creating account...' : 'Create account'}
            </button>
          </form>
        )}

        {mode === 'reset' && resetStep === 'email' && (
  <form className="form-stack" onSubmit={handlePasswordResetRequest}noValidate>
    <div>
    
    </div>

    <Field label="Registered email">
      <input
        type="email"
        placeholder="name@um.edu.my"
        value={resetForm.email}
        onChange={(event) => updateResetField('email', event.target.value)}
        required
      />
    </Field>

    <button type="submit" className="primary-btn full" disabled={isLoading}>
      {isLoading ? 'Sending...' : 'Send verification code'}
    </button>

    <button type="button" className="link-btn" onClick={() => { setMode('login'); clearStatus(); }}>
      Back to login
    </button>
  </form>
)}

{mode === 'reset' && resetStep === 'code' && (
  <form className="form-stack" onSubmit={handlePasswordResetConfirm}noValidate>
    <div>
      <h2>Enter verification code</h2>
      <p>Key in the 6-digit code sent to your email, then create a new password.</p>
    </div>

    <Field label="Email">
      <input
        type="email"
        value={resetForm.email}
        onChange={(event) => updateResetField('email', event.target.value)}
        required
      />
    </Field>

    <Field label="6-digit verification code">
      <input
        type="text"
        placeholder="Example: 123456"
        value={resetForm.code}
        onChange={(event) => updateResetField('code', event.target.value.replace(/\D/g, '').slice(0, 6))}
        maxLength={6}
        required
      />
    </Field>

    <Field label="New password">
      <PasswordInput
         placeholder="Enter new password"
         value={resetForm.newPassword}
         onChange={(event) => updateResetField('newPassword', event.target.value)}
         minLength={8}
      />
    </Field>

    <Field label="Confirm new password">
      <PasswordInput
        placeholder="Confirm new password"
        value={resetForm.confirmNewPassword}
        onChange={(event) => updateResetField('confirmNewPassword', event.target.value)}
        minLength={8}
      />
    </Field>

    <button type="submit" className="primary-btn full" disabled={isLoading}>
      {isLoading ? 'Resetting...' : 'Reset password'}
    </button>

    <button type="button" className="link-btn" onClick={() => { setResetStep('email'); clearStatus(); }}>
      Request a new code
    </button>
  </form>
)}

      </section>
    </div>
  );
}
