import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

const sections = ['home', 'file-transfer', 'about', 'how-it-works'];

function HomeIcon() {
  return <svg className="home-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z" /></svg>;
}

function FeatureIllustration({ variant }) {
  if (variant === 'privacy') return <svg className="feature-svg" viewBox="0 0 220 170" focusable="false" aria-hidden="true"><defs><linearGradient id="bs-bubble-grad" x1="25%" y1="12%" x2="85%" y2="92%"><stop offset="0%" stopColor="#7ca4ff"/><stop offset="52%" stopColor="#4574ec"/><stop offset="100%" stopColor="#2554d4"/></linearGradient><linearGradient id="bs-lock-grad" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stopColor="#ffffff"/><stop offset="100%" stopColor="#e5eeff"/></linearGradient><filter id="bs-soft-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="8" floodColor="#1e40af" floodOpacity="0.22"/></filter></defs><circle className="privacy-ring" cx="110" cy="84" r="56" fill="none" stroke="#bfdbfe" strokeWidth="2" strokeDasharray="6 6"/><circle className="float-dot dot-a" cx="46" cy="48" r="5" fill="#93c5fd"/><circle className="float-dot dot-b" cx="174" cy="46" r="4" fill="#ff9d82"/><circle className="float-dot dot-c" cx="178" cy="118" r="6" fill="#dbeafe"/><g className="privacy-bubble" filter="url(#bs-soft-shadow)"><path d="M110 26c31.5 0 57 24.4 57 54.5S141.5 135 110 135c-9.8 0-19-2.4-27.1-6.5l-21.2 6.8c-2.9.9-5.6-1.8-4.6-4.7l6.6-19.6C56.9 102.3 53 91.8 53 80.5 53 50.4 78.5 26 110 26Z" fill="url(#bs-bubble-grad)"/><ellipse cx="89" cy="44" rx="22" ry="7" fill="#ffffff" opacity="0.2" transform="rotate(-18 89 44)"/><g className="lock-group"><path className="lock-shackle" d="M97 75V64c0-7.2 5.8-13 13-13s13 5.8 13 13v11" fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round"/><rect className="lock-body" x="90" y="72" width="40" height="33" rx="9" fill="url(#bs-lock-grad)"/><circle cx="110" cy="85" r="4.2" fill="#2b5ce0"/><rect x="108.2" y="87" width="3.6" height="8" rx="1.8" fill="#2b5ce0"/></g></g></svg>;
  if (variant === 'security') return <svg className="feature-svg" viewBox="0 0 220 170" focusable="false" aria-hidden="true"><defs><linearGradient id="bs-phone-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#ff8a6b"/><stop offset="55%" stopColor="#6088f2"/><stop offset="100%" stopColor="#1e40af"/></linearGradient><linearGradient id="bs-shield-orange" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#ff8c6d"/><stop offset="100%" stopColor="#e85f3b"/></linearGradient><filter id="bs-card-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="7" floodColor="#1e3a8a" floodOpacity="0.18"/></filter></defs><path className="auth-blob auth-blob-left" d="M58 64c-14 2-24 16-20 31 3 12 13 24 26 24h10V64H58Z" fill="#dbeafe"/><path className="auth-blob auth-blob-right" d="M162 46c15 3 25 18 20 35-4 13-14 27-26 27h-9V46h15Z" fill="#ffe6df"/><g className="auth-phone" filter="url(#bs-card-shadow)"><rect x="74" y="20" width="72" height="126" rx="14" fill="#1e3a8a"/><rect x="79" y="25" width="62" height="116" rx="10" fill="url(#bs-phone-grad)"/><rect x="99" y="29" width="22" height="3.5" rx="1.75" fill="#ffffff" opacity="0.5"/><circle cx="110" cy="56" r="15" fill="#ffffff" opacity="0.28"/><circle cx="110" cy="52" r="5.5" fill="#ffffff"/><path d="M100 66c2.2-4 5.8-6 10-6s7.8 2 10 6" fill="#ffffff"/><rect x="88" y="80" width="44" height="12" rx="4" fill="#ffffff" opacity="0.92"/><rect x="93" y="84.5" width="24" height="3" rx="1.5" fill="#93c5fd"/><rect x="88" y="98" width="44" height="12" rx="4" fill="#ffffff" opacity="0.92"/><circle className="pw-dot pw-dot-1" cx="96" cy="104" r="2.3" fill="#2563eb"/><circle className="pw-dot pw-dot-2" cx="104" cy="104" r="2.3" fill="#2563eb"/><circle className="pw-dot pw-dot-3" cx="112" cy="104" r="2.3" fill="#2563eb"/><circle className="pw-dot pw-dot-4" cx="120" cy="104" r="2.3" fill="#2563eb"/><rect x="94" y="118" width="32" height="10" rx="5" fill="#ffffff" opacity="0.3"/></g><g className="auth-chip" filter="url(#bs-card-shadow)"><rect x="38" y="88" width="48" height="28" rx="8" fill="#ffffff"/><circle cx="50" cy="102" r="5" fill="#eff6ff"/><circle cx="50" cy="102" r="2" fill="#2563eb"/><rect x="59" y="98" width="20" height="3" rx="1.5" fill="#cbd5e1"/><rect x="59" y="104" width="14" height="3" rx="1.5" fill="#93c5fd"/></g><g className="auth-shield" filter="url(#bs-card-shadow)"><path d="M156 92l18 7v14c0 12-7.8 22-18 26-10.2-4-18-14-18-26V99l18-7Z" fill="url(#bs-shield-orange)"/><path className="auth-check" d="M148.5 113.5l5.2 5.2 10.3-10.7" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"/></g></svg>;
  return <svg className="feature-svg" viewBox="0 0 220 170" focusable="false" aria-hidden="true"><defs><linearGradient id="bs-folder-back" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#3b82f6"/><stop offset="100%" stopColor="#1e40af"/></linearGradient><linearGradient id="bs-folder-front" x1="0%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stopColor="#7dd3fc"/><stop offset="48%" stopColor="#3b82f6"/><stop offset="100%" stopColor="#1d4ed8"/></linearGradient><linearGradient id="bs-shield-frost" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#ffffff"/><stop offset="100%" stopColor="#dbeafe"/></linearGradient><filter id="bs-folder-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="7" floodColor="#1e40af" floodOpacity="0.2"/></filter></defs><g className="folder-group" filter="url(#bs-folder-shadow)"><path d="M58 42h34c4 0 7.4 2.3 9.2 5.7l3 5.3h58c6.6 0 12 5.4 12 12v62c0 6.6-5.4 12-12 12H58c-6.6 0-12-5.4-12-12V54c0-6.6 5.4-12 12-12Z" fill="url(#bs-folder-back)"/><g className="folder-sheet-back"><rect x="64" y="47" width="96" height="62" rx="6" fill="#eff6ff"/></g><g className="folder-sheet-front"><rect x="70" y="38" width="84" height="68" rx="6" fill="#ffffff"/><rect x="82" y="50" width="38" height="4" rx="2" fill="#93c5fd"/><rect x="82" y="59" width="56" height="3.5" rx="1.75" fill="#dbeafe"/><rect x="82" y="67" width="46" height="3.5" rx="1.75" fill="#dbeafe"/></g><path className="folder-front" d="M46 72c0-6.6 5.4-12 12-12h104c6.6 0 12 5.4 12 12l-4 55c-.5 6.6-6 12-12.6 12H62.6c-6.6 0-12.1-5.4-12.6-12L46 72Z" fill="url(#bs-folder-front)"/></g><g className="limit-shield" filter="url(#bs-folder-shadow)"><path d="M54 88l22 8.5v16.5c0 14.5-9.5 26.5-22 31.5-12.5-5-22-17-22-31.5V96.5L54 88Z" fill="url(#bs-shield-frost)" stroke="#93c5fd" strokeWidth="1.5"/><path d="M45 113.5l6.2 6.2 12.3-12.7" fill="none" stroke="#2563eb" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"/></g><g className="limit-badge" filter="url(#bs-folder-shadow)"><rect x="134" y="28" width="54" height="26" rx="13" fill="#ff714b"/><text x="161" y="45" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="700" fontFamily="Segoe UI, Arial, sans-serif">1–10x</text></g></svg>;
}

function useHomepageInteractions() {
  const [activeTab, setActiveTab] = useState('upload');
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeSection, setActiveSection] = useState('home');
  const [activeStep, setActiveStep] = useState(0);
  const activeStepRef = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [csrfToken, setCsrfToken] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const nameRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectStep = (index) => {
    activeStepRef.current = index;
    setActiveStep(index);
  };

  useEffect(() => {
    let active = true;
    fetch('/api/auth/csrf', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then((response) => response.json())
      .then((data) => { if (active) { setCsrfToken(data.csrfToken || ''); setCurrentUser(data.user || null); } })
      .catch(() => { if (active) setError('The file transfer service is temporarily unavailable.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        document.querySelector('.home-header')?.classList.toggle('is-scrolled', window.scrollY > 32);
        const marker = window.innerHeight * 0.35;
        const visible = sections.filter((id) => document.getElementById(id)?.getBoundingClientRect().top <= marker);
        setActiveSection(visible.at(-1) || 'home');
      });
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('hashchange', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('hashchange', update);
    };
  }, []);

  useEffect(() => {
    const nav = document.querySelector('.desktop-nav');
    const syncIndicator = () => {
      const active = nav?.querySelector(`[data-nav-section="${activeSection}"]`);
      if (!active || !nav) return;
      nav.style.setProperty('--active-left', `${active.offsetLeft}px`);
      nav.style.setProperty('--active-width', `${active.offsetWidth}px`);
    };
    syncIndicator();
    const observer = nav && 'ResizeObserver' in window ? new ResizeObserver(syncIndicator) : null;
    if (nav && observer) observer.observe(nav);
    window.addEventListener('resize', syncIndicator);
    return () => { observer?.disconnect(); window.removeEventListener('resize', syncIndicator); };
  }, [activeSection]);

  useEffect(() => {
    const grid = document.querySelector('.about-section .feature-grid');
    const cards = [...(grid?.querySelectorAll('.feature-card') || [])];
    const timeline = document.querySelector('.steps-timeline');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cardObserver;
    let stepObserver;
    let timer;
    let inView = false;
    let hovered = false;
    if (cards.length && !reduced && 'IntersectionObserver' in window) {
      grid.classList.add('is-reveal-ready');
      cardObserver = new IntersectionObserver((entries, observer) => entries.forEach((entry) => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); }
      }), { threshold: 0.16 });
      cards.forEach((card) => cardObserver.observe(card));
    } else cards.forEach((card) => card.classList.add('is-visible'));

    const applyStep = (index) => {
      const items = [...(timeline?.querySelectorAll('.timeline-item') || [])];
      if (!items.length) return;
      const current = (index + items.length) % items.length;
      selectStep(current);
      timeline.dataset.currentStep = String(current);
      items.forEach((item, idx) => {
        item.classList.toggle('is-current', idx === current);
        item.classList.toggle('is-passed', idx < current);
        item.classList.toggle('is-connected', idx < current);
        item.querySelector('.timeline-node')?.setAttribute('aria-pressed', String(idx === current));
      });
    };
    const stop = () => { clearTimeout(timer); timer = undefined; };
    const schedule = (delay) => {
      stop();
      if (reduced || hovered || !inView) return;
      timer = setTimeout(() => { const next = (activeStepRef.current + 1) % 4; applyStep(next); schedule(2100); }, delay);
    };
    timeline?.querySelectorAll('.timeline-item').forEach((item, index) => {
      item.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'mouse') return;
        hovered = true; stop(); applyStep(index);
      });
      item.querySelector('.timeline-node')?.addEventListener('focus', () => { hovered = true; stop(); applyStep(index); });
      item.querySelector('.timeline-node')?.addEventListener('click', () => { applyStep(index); if (!hovered) schedule(2600); });
      item.querySelector('.timeline-card')?.addEventListener('click', () => { applyStep(index); if (!hovered) schedule(2600); });
    });
    const leave = (event) => { if (event.pointerType !== 'mouse') return; hovered = false; schedule(1400); };
    const focusOut = (event) => { if (!timeline?.contains(event.relatedTarget)) { hovered = false; schedule(1400); } };
    timeline?.addEventListener('pointerleave', leave);
    timeline?.addEventListener('focusout', focusOut);
    if (timeline && 'IntersectionObserver' in window) {
      stepObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
        inView = entry.isIntersecting;
        if (inView) schedule(950); else stop();
      }), { threshold: 0.05 });
      stepObserver.observe(timeline);
    }
    return () => {
      cardObserver?.disconnect(); stepObserver?.disconnect(); stop();
      timeline?.removeEventListener('pointerleave', leave);
      timeline?.removeEventListener('focusout', focusOut);
    };
  }, []);

  const selectFile = (picked) => {
    setError('');
    if (!picked) { setFile(null); return; }
    setFile(picked);
    if (nameRef.current && !nameRef.current.value) nameRef.current.value = picked.name.replace(/\.[^.]+$/, '').slice(0, 100);
  };
  const upload = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (file && file.size > 5 * 1024 * 1024) { setError('Choose a file up to 5 MiB.'); return; }
    const button = form.querySelector('button[type="submit"]');
    setBusy(true); setError(''); setUploading(true);
    const request = new XMLHttpRequest();
    request.open('POST', '/api/home/upload');
    const token = csrfToken;
    if (token) request.setRequestHeader('X-CSRF-Token', token);
    request.setRequestHeader('Accept', 'application/json');
    request.addEventListener('load', () => {
      setBusy(false); setUploading(false);
      if (request.status >= 400) { let body = {}; try { body = JSON.parse(request.responseText); } catch {} setError(body.error || 'The upload could not be completed. Please try again.'); return; }
      window.location.assign('/dashboard');
    });
    request.addEventListener('error', () => { setBusy(false); setUploading(false); setError('Upload failed because of a network error. Please try again.'); });
    const body = new FormData(form); body.set('expiryDuration', '24h');
    request.send(body);
    if (button) button.textContent = 'Uploading…';
  };
  return { activeTab, setActiveTab, file, selectFile, fileInputRef, nameRef, error, busy, upload, activeSection, activeStep, setActiveStep: selectStep, uploading, csrfToken, currentUser };
}

function Home() {
  const ui = useHomepageInteractions();
  const message = new URLSearchParams(window.location.search).get('message');
  const csrfToken = ui.csrfToken;
  const currentUser = ui.currentUser;
  const action = currentUser ? '/login' : '/signup';
  const ctaLabel = currentUser ? 'Login' : 'Get Started';
  const navItems = [['home', 'Home'], ['file-transfer', 'File Transfer'], ['about', 'About'], ['how-it-works', 'How It Works']];
  const onDrop = (event) => {
    event.preventDefault(); event.currentTarget.classList.remove('is-dragging');
    ui.selectFile(event.dataTransfer.files[0]);
    if (event.dataTransfer.files[0] && ui.fileInputRef.current) {
      const transfer = new DataTransfer(); transfer.items.add(event.dataTransfer.files[0]); ui.fileInputRef.current.files = transfer.files;
    }
  };
  return <>
    <header className="site-header home-header"><div className="site-nav-wrap">
      <Link className="wordmark" to="/" aria-label="ByteSafe home">ByteSafe</Link>
      <nav className="desktop-nav" aria-label="Main navigation">{navItems.map(([id, label]) => <a key={id} className={ui.activeSection === id ? 'nav-current' : ''} href={`#${id}`} data-nav-section={id} aria-current={ui.activeSection === id ? 'location' : undefined}>{id === 'home' && <HomeIcon/>}{label}</a>)}</nav>
      <nav className="desktop-actions" aria-label="Account navigation"><Link className="button button-outline button-small" to="/login">Login</Link><Link className="button button-orange button-small" to="/signup">Register User</Link></nav>
      <details className="mobile-nav"><summary aria-label="Open navigation">Menu</summary><nav aria-label="Mobile navigation">{navItems.map(([id, label]) => <a key={id} href={`#${id}`} data-nav-section={id} className={ui.activeSection === id ? 'nav-current' : ''} aria-current={ui.activeSection === id ? 'location' : undefined}>{id === 'home' && <HomeIcon/>}{label}</a>)}<Link to="/login">Login</Link><Link to="/signup">Register User</Link></nav></details>
    </div></header>
    <main>
      <section className="hero" id="home" aria-labelledby="hero-title"><div className="hero-content-panel">{message && <div className="site-notice" role="status">{message}</div>}<p className="eyebrow">FILE SHARING, MADE CLEAR</p><h1 id="hero-title">Share Files.<br/><span>Not Your Privacy.</span></h1><p className="hero-copy">Create a share link with a download limit and keep track of files you share.</p><div className="hero-actions"><Link className="button button-orange" to={action}>{ctaLabel}</Link><a className="button button-outline" href="#about">Learn More</a></div></div></section>

      <section className="home-transfer-section" id="file-transfer" aria-labelledby="transfer-title"><div className="section-width"><div className="home-transfer-heading"><div><p className="eyebrow">SEND OR RECEIVE A FILE</p><h2 id="transfer-title">File transfer</h2><p>Upload one file up to 5 MiB after signing in, or download a file with its share key.</p></div><div className="home-transfer-tabs" role="tablist" aria-label="Choose upload or download"><button className={ui.activeTab === 'upload' ? 'is-active' : ''} type="button" role="tab" id="home-upload-tab" aria-controls="home-upload-panel" aria-selected={ui.activeTab === 'upload'} onClick={() => ui.setActiveTab('upload')}>Upload</button><button className={ui.activeTab === 'download' ? 'is-active' : ''} type="button" role="tab" id="home-download-tab" aria-controls="home-download-panel" aria-selected={ui.activeTab === 'download'} onClick={() => ui.setActiveTab('download')}>Download</button></div></div>
        <form className="home-transfer-panel" id="home-upload-panel" action="/home/upload" method="post" encType="multipart/form-data" role="tabpanel" aria-labelledby="home-upload-tab" hidden={ui.activeTab !== 'upload'} onSubmit={ui.upload}>
          <input type="hidden" name="_csrf" value={csrfToken}/>
          <label className="home-transfer-file" htmlFor="home-transfer-file" onDragEnter={(e) => {e.preventDefault(); e.currentTarget.classList.add('is-dragging');}} onDragOver={(e) => {e.preventDefault(); e.currentTarget.classList.add('is-dragging');}} onDragLeave={(e) => {e.preventDefault(); e.currentTarget.classList.remove('is-dragging');}} onDrop={onDrop}>
            <span className="home-transfer-upload-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <strong id="home-transfer-file-name">{ui.file?.name || 'Choose a file or drag it here'}</strong><span id="home-transfer-file-info">{ui.file ? `${(ui.file.size / (1024 * 1024)).toFixed(2)} MB · Maximum 5 MiB` : 'One file · Any format · Maximum 5 MiB'}</span><span className="home-transfer-browse">Browse files</span><input ref={ui.fileInputRef} id="home-transfer-file" type="file" name="file" required onChange={(e) => ui.selectFile(e.target.files[0])}/>
          </label>
          <label className="home-transfer-name" htmlFor="home-transfer-name">File name<input ref={ui.nameRef} id="home-transfer-name" type="text" name="name" maxLength="100" placeholder="Name this share" required/></label>
          <div className="home-transfer-options"><label htmlFor="home-transfer-limit">Download limit<select id="home-transfer-limit" name="limit">{[1,2,3].map((limit) => <option key={limit} value={limit}>{limit} {limit === 1 ? 'download' : 'downloads'}</option>)}</select></label><button className="button button-orange" type="submit" disabled={ui.busy}>{ui.uploading ? 'Uploading…' : 'Create share link'}</button></div>
          <p className="home-transfer-error" role="alert" hidden={!ui.error}>{ui.error}</p>
        </form>
        <form className="home-transfer-panel" id="home-download-panel" action="/download" method="post" role="tabpanel" aria-labelledby="home-download-tab" hidden={ui.activeTab !== 'download'}><input type="hidden" name="_csrf" value={csrfToken}/><label className="home-transfer-name" htmlFor="home-share-key">Transfer ID or share key<input id="home-share-key" type="text" name="secure_key" maxLength="128" placeholder="Paste the transfer ID or share key" required/></label><button className="button button-orange" type="submit">Download file</button></form>
      </div></section>

      <section className="content-section section-width about-section" id="about" aria-labelledby="about-title"><div className="section-intro"><p className="eyebrow">ABOUT BYTESAFE</p><h2 id="about-title">Your Files. Your Control.</h2><p>ByteSafe helps you create simple file links with clear limits. Here is what this version supports today.</p></div><div className="feature-grid">
        <article className="feature-card feature-card--privacy"><div className="feature-visual" aria-hidden="true"><div className="feature-glow"/><FeatureIllustration variant="privacy"/></div><div className="feature-body"><div className="feature-meta"><span className="feature-number">01</span><span className="feature-tag">Random share keys</span></div><h3>Privacy First</h3><p>Share links use random keys and a download limit. Shared files remain on the app host until removed.</p></div></article>
        <article className="feature-card feature-card--security"><div className="feature-visual" aria-hidden="true"><div className="feature-glow"/><FeatureIllustration variant="security"/></div><div className="feature-body"><div className="feature-meta"><span className="feature-number">02</span><span className="feature-tag">bcrypt &amp; sessions</span></div><h3>Account Security</h3><p>Passwords are stored as bcrypt hashes, and account pages use protected server sessions.</p><small className="feature-note">File contents are not encrypted in this version.</small></div></article>
        <article className="feature-card feature-card--limits"><div className="feature-visual" aria-hidden="true"><div className="feature-glow"/><FeatureIllustration variant="limits"/></div><div className="feature-body"><div className="feature-meta"><span className="feature-number">03</span><span className="feature-tag">1–3 homepage · 1–10 registered</span></div><h3>Limited Sharing</h3><p>Allow one to three homepage downloads or up to ten registered downloads, and set the link to expire after 1 hour, 24 hours or 7 days.</p></div></article>
      </div></section>

      <section className="content-section steps-section" id="how-it-works" aria-labelledby="steps-title"><div className="section-width steps-split"><div className="steps-intro-col"><span className="steps-pill">How it works?</span><h2 id="steps-title">How It Works</h2><p className="steps-lead">Four steps using the transfer features available in ByteSafe today.</p><p className="implementation-note">Encryption, device-side decryption and peer-to-peer transfer are not implemented yet.</p><div className="steps-intro-actions"><Link className="button button-orange button-small" to={action}>{ctaLabel}</Link></div></div><ol className="steps-timeline" data-current-step={ui.activeStep} aria-label="Transfer workflow steps">{[['Select files','Choose a file from your device, up to 5 MiB.'],['Set a limit','Choose how long the link lasts and how many downloads it allows.'],['Share the link','ByteSafe stores the file on the app host and creates a random share key.'],['Recipient downloads','The recipient opens the link and downloads the file from the app host.']].map(([title, desc], i) => <li key={title} className={`timeline-item${i === ui.activeStep ? ' is-current' : ''}${i < ui.activeStep ? ' is-passed is-connected' : ''}`} data-step={i + 1}><button type="button" className="timeline-node" aria-pressed={i === ui.activeStep} aria-label={`Step ${i + 1}: ${title}`} onClick={() => ui.setActiveStep(i)}>{i + 1}</button><div className="timeline-card" data-step-card={i}><h3 className="timeline-card-title">{title}</h3><p className="timeline-card-desc">{desc}</p></div></li>)}</ol></div></section>

      <section className="final-cta section-width" aria-labelledby="cta-title"><div className="final-cta-copy"><h2 id="cta-title">Ready to share a file?</h2><p>Share your files with confidence. Get started with a secure, download-limited link and stay in control of how your files are accessed.</p><Link className="button button-orange" to={action}>Start Sharing</Link></div></section>
    </main>
    <footer className="site-footer home-footer"><div className="section-width footer-inner"><div className="footer-columns"><nav aria-label="Explore ByteSafe"><h2>Explore</h2><a href="#home">Home</a><a href="#about">About</a><a href="#how-it-works">How it works</a></nav><div className="footer-about"><h2>File sharing, made clear.</h2><p>Create a share link with a download limit and keep track of the files you share.</p></div><div className="footer-cta"><p>Ready to connect</p><Link className="footer-cta-link" to={action}>{ctaLabel}<span aria-hidden="true">↗</span></Link></div></div><div className="footer-wordmark" aria-label="ByteSafe">BYTESAFE</div><div className="footer-bottom"><span>{new Date().getFullYear()} ByteSafe</span><a href="#home">Back to Top <svg className="button-arrow-icon button-arrow-icon--up" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19V5m0 0L6 11m6-6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></a></div></div></footer>
  </>;
}

export default Home;
