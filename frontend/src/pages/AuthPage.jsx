import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../services/api.js';

export default function AuthPage({ mode }) {
  const signup = mode === 'signup';
  const location = useLocation();
  const navigate = useNavigate();
  const [csrfToken, setCsrfToken] = useState('');
  const [error, setError] = useState(new URLSearchParams(location.search).get('error') || '');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/css/auth.css';
    document.head.append(stylesheet);
    document.body.classList.add('auth-page', signup ? 'signup-page' : 'login-page');
    document.title = signup ? 'Create account · ByteSafe' : 'Log in · ByteSafe';
    api('/auth/csrf').then((data) => {
      if (!active) return;
      setCsrfToken(data.csrfToken);
      if (data.user) window.location.assign('/dashboard');
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    });
    return () => {
      active = false;
      stylesheet.remove();
      document.body.classList.remove('auth-page', 'signup-page', 'login-page');
    };
  }, [signup]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    if (!csrfToken) {
      setError('Your form security token is not ready. Please reload the page and try again.');
      return;
    }

    setSubmitting(true);
    setError('');
    const body = new URLSearchParams(new FormData(form));
    try {
      const result = await api(`/auth/${signup ? 'signup' : 'login'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'X-CSRF-Token': csrfToken
        },
        body
      });
      if (result.redirect === '/waiting') {
        navigate('/waiting', { replace: true });
      } else if (result.redirect) {
        window.location.assign(result.redirect);
      }
    } catch (requestError) {
      setError(requestError.message);
      setSubmitting(false);
    }
  }

  return <div className={`auth-page${signup ? ' signup-page' : ' login-page'}`}>
    <main className="auth-main auth-page-main">
      <div className="auth-layout">
        <section className="auth-card auth-panel" aria-labelledby="auth-title">
          <Link className="auth-brand" to="/"><span className="brand-mark" aria-hidden="true">B</span> ByteSafe</Link>
          <h1 id="auth-title">{signup ? 'Create Your Account' : 'Welcome Back'}</h1>
          <p className="auth-intro">{signup ? 'Get started with file sharing and download limits.' : 'Log in to continue sharing files.'}</p>
          {error && <p className="form-message" role="alert">{error}</p>}
          <div className="auth-divider" role="presentation"><span>{signup ? 'or create an account with email' : 'or log in with email'}</span></div>
          <form className="auth-form" action={signup ? '/signup' : '/login'} method="post" onSubmit={submit}>
            <input type="hidden" name="_csrf" value={csrfToken}/>
            {signup && <>
              <label htmlFor="name">Full Name</label>
              <input id="name" type="text" name="name" placeholder="Your name" autoComplete="name" maxLength="120" required/>
              <label htmlFor="username">Username</label>
              <input id="username" type="text" name="username" placeholder="Choose a username" autoComplete="username" minLength="3" maxLength="30" pattern="[A-Za-z0-9._-]+" aria-describedby="username-help" required/>
              <p className="password-help" id="username-help">Use 3–30 letters, numbers, dots, underscores or hyphens.</p>
              <label htmlFor="email">Email Address</label>
              <input id="email" type="email" name="email" placeholder="you@example.com" autoComplete="email" maxLength="254" required/>
            </>}
            {!signup && <>
              <label htmlFor="identifier">Email address or username</label>
              <input id="identifier" type="text" name="identifier" placeholder="you@example.com" autoComplete="username" maxLength="254" required/>
            </>}
            <label htmlFor="password">Password</label>
            <div className="password-wrap">
              <input id="password" type={passwordVisible ? 'text' : 'password'} name="password" placeholder={signup ? 'At least 8 characters' : 'Your password'} minLength={signup ? '8' : undefined} maxLength="72" autoComplete={signup ? 'new-password' : 'current-password'} aria-describedby={signup ? 'password-help' : undefined} required/>
              <button className="password-toggle" type="button" onClick={() => setPasswordVisible((visible) => !visible)} aria-controls="password" aria-pressed={passwordVisible}>{passwordVisible ? 'Hide' : 'Show'}</button>
            </div>
            {signup && <p className="password-help" id="password-help">Use 8 or more characters. Passwords are limited to 72 UTF-8 bytes.</p>}
            <button className="auth-submit" type="submit" disabled={submitting}>{submitting ? (signup ? 'Creating account…' : 'Signing in…') : (signup ? 'Create Account' : 'Log in')}</button>
          </form>
          <p className="auth-switch">{signup ? 'Already have an account?' : "Don't have an account?"} <Link to={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Sign up'}</Link></p>
          <Link className="auth-home-link" to="/">Back to Home</Link>
        </section>
      </div>
    </main>
  </div>;
}
