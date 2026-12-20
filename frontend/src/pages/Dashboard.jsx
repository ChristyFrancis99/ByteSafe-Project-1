import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const expiryLabels = { '1h': '1 hour', '24h': '24 hours', '7d': '7 days' };

function useDashboardStyles() {
  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/css/dashboard.css';
    link.dataset.dashboardStyles = 'true';
    document.head.append(link);
    return () => link.remove();
  }, []);
}

export function DashboardNav({ user, csrfToken, onSearch, showSearch = true }) {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('bytesafe-user-theme') === 'dark'; } catch { return false; }
  });
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { document.querySelector('.app-shell')?.classList.toggle('dark', dark); }, [dark]);
  useEffect(() => {
    const close = (event) => {
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      if (event.type === 'click' && event.target.closest('#user-menu')) return;
      setMenuOpen(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', close); };
  }, []);
  const toggleTheme = () => {
    const next = !dark; setDark(next);
    try { localStorage.setItem('bytesafe-user-theme', next ? 'dark' : 'light'); } catch { /* Keep current-page theme. */ }
  };
  return <header className="site-header dashboard-header"><div className="site-nav-wrap site-nav-wrap--dashboard">
    <a className="wordmark" href="/dashboard" aria-label="ByteSafe dashboard home">ByteSafe</a>
    {showSearch && <label className="search-box dashboard-header-search" htmlFor="file-search"><span aria-hidden="true">⌕</span><input id="file-search" type="search" placeholder="Search recent shares..." autoComplete="off" onChange={(event) => onSearch?.(event.target.value)} /></label>}
    <div className="desktop-actions"><button type="button" className={`user-theme-toggle${dark ? ' is-dark' : ''}`} aria-label="Toggle dark mode" aria-pressed={dark} onClick={toggleTheme}><span>Light</span><span>Dark</span></button>
      <div className="user-menu" id="user-menu"><button type="button" className="user-menu-trigger" aria-haspopup="true" aria-expanded={menuOpen} aria-controls="user-menu-dropdown" onClick={() => setMenuOpen(!menuOpen)}><span className="user-menu-name">{user?.name || user?.username}</span><span className="user-menu-caret" aria-hidden="true">▾</span></button>
        <div className="user-menu-dropdown" id="user-menu-dropdown" role="menu" hidden={!menuOpen}><a className="user-menu-item" href="/dashboard/settings" role="menuitem">Settings</a><form action="/logout" method="POST" role="none"><input type="hidden" name="_csrf" value={csrfToken}/><button className="user-menu-item user-menu-logout" type="submit" role="menuitem">Logout</button></form></div>
      </div>
    </div>
  </div></header>;
}

export function TransferPanels({ csrfToken, onCreated, showToast, shares, search, shareKey }) {
  const [mode, setMode] = useState(typeof window !== 'undefined' && window.location.hash.includes('download') ? 'download' : 'upload');
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadMessage, setUploadMessage] = useState('Select a file and add a name to get started.');
  const [uploadError, setUploadError] = useState('');
  const [downloadKey, setDownloadKey] = useState('');
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [downloadError, setDownloadError] = useState('');
  const [result, setResult] = useState('');
  const [dragging, setDragging] = useState(false);
  const navigate = useNavigate();

  const handleUpload = (event) => {
    event.preventDefault(); setUploadError(''); setUploading(true); setUploadPercent(0); setUploadMessage('Keep this page open while the upload finishes.');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const request = new XMLHttpRequest(); request.open('POST', '/api/dashboard/upload'); request.withCredentials = true;
    request.setRequestHeader('X-CSRF-Token', csrfToken); request.setRequestHeader('Accept', 'application/json');
    request.upload.addEventListener('progress', (progress) => { if (progress.lengthComputable) setUploadPercent(Math.round(progress.loaded / progress.total * 100)); });
    request.addEventListener('load', () => {
      setUploading(false);
      let data = {}; try { data = JSON.parse(request.responseText); } catch { /* General error below. */ }
      if (request.status === 401) return navigate('/login?next=dashboard');
      if (request.status < 200 || request.status >= 300) { setUploadError(data.error || 'The upload could not be completed. Please try again.'); setUploadMessage('Check the details and try again.'); return; }
      onCreated(data.shareKey); setFile(null); setUploadMessage('Your share link is ready to copy and send.'); formElement.reset();
    });
    request.addEventListener('error', () => { setUploading(false); setUploadError('Upload failed because of a network error. Please try again.'); setUploadMessage('Check your connection and try again.'); });
    request.send(form);
  };

  const handleDownload = (event) => {
    event.preventDefault(); setDownloadError(''); setResult(''); setDownloadBusy(true); setDownloadPercent(0);
    const request = new XMLHttpRequest(); request.open('POST', '/api/dashboard/download'); request.withCredentials = true; request.responseType = 'blob';
    request.setRequestHeader('X-CSRF-Token', csrfToken); request.setRequestHeader('X-Requested-With', 'XMLHttpRequest'); request.setRequestHeader('Accept', 'application/json');
    request.addEventListener('progress', (progress) => { if (progress.lengthComputable) setDownloadPercent(Math.round(progress.loaded / progress.total * 100)); });
    request.addEventListener('load', async () => {
      setDownloadBusy(false);
      const disposition = request.getResponseHeader('Content-Disposition') || '';
      if (request.status === 401) return navigate('/login?next=dashboard');
      if (request.status >= 200 && request.status < 300 && /attachment/i.test(disposition)) {
        const url = URL.createObjectURL(request.response); const link = document.createElement('a');
        const name = disposition.match(/filename="?([^";]+)"?/i)?.[1] || 'shared-file';
        link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setResult('Download complete. Check your device’s downloads.'); setDownloadPercent(100); return;
      }
      try { const body = JSON.parse(await request.response.text()); setDownloadError(body.error || 'The transfer is unavailable. Check the ID, expiry, and remaining downloads.'); }
      catch { setDownloadError('The transfer is unavailable. Check the ID, expiry, and remaining downloads.'); }
    });
    request.addEventListener('error', () => { setDownloadBusy(false); setDownloadError('Download failed because of a network error. Try again.'); });
    request.send(new URLSearchParams({ _csrf: csrfToken, secure_key: downloadKey.trim() }));
  };

  const setSelectedFile = (selected) => { setFile(selected || null); setUploadMessage(selected ? `${selected.name} is selected and ready for upload.` : 'Select a file and add a name to get started.'); };
  return <div className="dashboard-grid"><div className="main-column">
    <section className="section-block upload-panel upload-panel--dashboard" id="upload-workspace" aria-labelledby="upload-title" hidden={mode !== 'upload'}>
      <div className="section-heading"><div><p className="eyebrow">SEND A FILE</p><h2 id="upload-title">Share a File</h2><p className="upload-intro">Choose a file and set its download limit and link expiry.</p></div><span className="limit-label">Up to 1 GiB</span></div>
      <form id="upload-form" action="/api/dashboard/upload" method="POST" encType="multipart/form-data" onSubmit={handleUpload}>
        <input type="hidden" name="_csrf" value={csrfToken}/><div className="upload-field-grid">
          <label className="upload-field" htmlFor="share-name"><span>Name</span><input id="share-name" type="text" name="name" maxLength="100" placeholder="Name this share" autoComplete="off" required/></label>
          <label className="upload-field" htmlFor="share-description"><span>Description <small>Optional</small></span><textarea id="share-description" name="description" maxLength="500" rows="3" placeholder="Add a note for the recipient"/></label>
        </div>
        <label className={`drop-zone${file ? ' has-file' : ''}${dragging ? ' is-dragging' : ''}`} id="drop-zone" htmlFor="file" onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { event.preventDefault(); setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); const selected = event.dataTransfer.files[0]; if (selected) { const transfer = new DataTransfer(); transfer.items.add(selected); document.getElementById('file').files = transfer.files; setSelectedFile(selected); } }}>
          <input id="file" type="file" name="file" required onChange={(event) => setSelectedFile(event.target.files[0])}/><span className="drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span><span className="drop-title" id="file-name">{file?.name || 'Choose one file or drag it here'}</span><span className="drop-help" id="file-meta">{file ? `${file.type || 'File'} · ${(file.size / 1048576).toFixed(2)} MB` : 'One file · Any format · Maximum 1 GiB'}</span><span className="file-validation-copy">Previews for common image, audio, video, and PDF formats</span><span className="browse-files">Browse files</span>
        </label>
        {file && <button className="link-button clear-file" type="button" onClick={() => { setSelectedFile(null); document.getElementById('file').value = ''; }}>Remove selected file</button>}
        <div className="upload-options"><label htmlFor="limit">Download limit<select id="limit" name="limit" required aria-describedby="link-limits-help">{Array.from({ length: 10 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} {index === 0 ? 'download' : 'downloads'}</option>)}</select></label>
          <label htmlFor="expiry-duration">Link expiry<select id="expiry-duration" name="expiryDuration" required aria-describedby="link-limits-help" defaultValue="24h"><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="7d">7 days</option></select></label>
          <button className="button button-orange" id="upload-submit" type="submit" disabled={uploading}>{uploading ? 'Uploading…' : <>Create share link <svg className="button-arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m0 0-6-6m6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></>}</button>
        </div><p className="upload-intro" id="link-limits-help">The link stops working when time runs out or the download limit is reached, whichever comes first.</p>
        {uploadError && <p className="form-error" id="upload-error" role="alert">{uploadError}</p>}
      </form>
    </section>
    <section className="section-block upload-panel download-workspace" id="download-workspace" aria-labelledby="download-title" hidden={mode !== 'download'}><div className="section-heading"><div><p className="eyebrow">RECEIVE A FILE</p><h2 id="download-title">Download a file</h2><p className="upload-intro">Enter the transfer ID or share key. Review details before downloading.</p></div></div>
      <form action="/api/dashboard/download" method="POST" className="dashboard-download-form" id="dashboard-download-form" onSubmit={handleDownload}><label htmlFor="dashboard-share-key">Transfer ID or share key</label><div className="transfer-id-row"><input id="dashboard-share-key" type="text" maxLength="128" placeholder="Paste the transfer ID" required value={downloadKey} onChange={(event) => setDownloadKey(event.target.value)}/>{downloadKey.trim() && <a className="button button-outline" id="share-review-link" href={`/?key=${encodeURIComponent(downloadKey.trim())}`} target="_blank" rel="noopener">Review details</a>}</div><button className="button button-orange button-full" id="download-submit" type="submit" disabled={downloadBusy}>{downloadBusy ? 'Preparing download…' : 'Download file'}</button></form>
      {downloadBusy && <div className="download-progress" role="status"><div><span>{downloadPercent ? 'Downloading file…' : 'Starting secure-key check…'}</span><span>{downloadPercent}%</span></div><div className="progress-track"><span style={{ width: `${downloadPercent}%` }}/></div></div>}{downloadError && <p className="download-result is-error" role="alert">{downloadError}</p>}{result && <p className="download-result" role="status">{result}</p>}
    </section>
  </div><aside className="activity-column" aria-label="Transfer tools and recent shares"><div className="dashboard-transfer-tabs" role="tablist" aria-label="Choose transfer type"><button className={mode === 'upload' ? 'is-active' : ''} type="button" role="tab" id="upload-tab" aria-controls="upload-workspace" aria-selected={mode === 'upload'} onClick={() => setMode('upload')}><svg className="transfer-tab-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg> Upload</button><button className={mode === 'download' ? 'is-active' : ''} type="button" role="tab" id="download-tab" aria-controls="download-workspace" aria-selected={mode === 'download'} onClick={() => setMode('download')}><svg className="transfer-tab-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v12m0 0 5-5m-5 5-5-5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg> Download</button></div>
    <section className="side-panel upload-status-panel" id="upload-status"><div><p className="eyebrow">{mode === 'upload' ? 'UPLOAD STATUS' : 'DOWNLOAD STATUS'}</p><h2>{mode === 'upload' ? (uploading ? 'Uploading your file' : file ? 'Ready to share' : shareKey ? 'Completed' : 'Ready to upload') : downloadBusy ? 'Preparing download' : 'Ready to download'}</h2><p className="upload-status-copy">{mode === 'upload' ? uploadMessage : 'Enter a transfer ID to check its availability.'}</p>{uploading && mode === 'upload' && <div className="upload-progress" role="status"><div><span>Uploading file…</span><span>{uploadPercent}%</span></div><div className="progress-track"><span style={{ width: `${uploadPercent}%` }}/></div></div>}</div></section>
    <RecentShares shares={shares} search={search} showToast={showToast}/>
  </aside></div>;
}

function RecentShares({ shares, showToast, search }) {
  const filtered = useMemo(() => shares.filter((item) => `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(search.toLowerCase())), [shares, search]);
  return <section className="side-panel" aria-labelledby="activity-title"><p className="eyebrow">LATEST SHARES</p><h2 id="activity-title">Recently uploaded</h2>{shares.length ? filtered.length ? <ol className="activity-list">{filtered.map((file) => <li className="file-item" data-category={file.category} data-search={`${file.name} ${file.category} ${file.description}`.toLowerCase()} key={file.key}><span className="activity-name">{file.name}</span>{file.description && <span className="activity-description">{file.description}</span>}<span>{file.sizeLabel} · {file.isExpired || file.lifecycleStatus === 'invalid-metadata' ? (file.isExpired ? 'Expired' : 'Unavailable') : `${file.remainingDownloads} ${file.remainingDownloads === 1 ? 'download' : 'downloads'} left`}</span><time dateTime={file.createdAt}>{new Date(file.createdAt).toLocaleDateString()}</time>{file.canDownload && <button className="copy-button activity-copy" type="button" onClick={() => showToast(file.key)}>Copy link</button>}</li>)}</ol> : <p className="filter-empty">No shares match your search.</p> : <p className="side-empty">Your recent shares will appear here after you create one.</p>}</section>;
}

export default function Dashboard() {
  useDashboardStyles();
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [search, setSearch] = useState(''); const [toast, setToast] = useState('');
  const location = useLocation(); const navigate = useNavigate();
  const refresh = async (key) => {
    const query = new URLSearchParams(); if (key) query.set('key', key);
    const response = await fetch(`/api/dashboard${query.size ? `?${query}` : ''}`, { credentials: 'include', headers: { Accept: 'application/json' } });
    let payload = {}; try { payload = await response.json(); } catch { /* malformed response */ }
    if (response.status === 401) { navigate('/login?next=dashboard', { replace: true }); return; }
    if (!response.ok) throw new Error(payload.error || 'The dashboard could not be loaded.');
    setData(payload);
  };
  useEffect(() => { refresh(new URLSearchParams(location.search).get('key')).catch((cause) => setError(cause.message)); }, [location.search]);
  useEffect(() => { document.title = 'Dashboard · ByteSafe'; }, []);
  const showToast = async (key) => { const link = new URL('/', window.location.origin); link.searchParams.set('key', key); try { await navigator.clipboard.writeText(link.toString()); setToast('Share link copied'); } catch { setToast(link.toString()); } window.setTimeout(() => setToast(''), 2500); };
  if (error) return <main className="share-main section-width"><section className="share-card"><p className="eyebrow">DASHBOARD</p><h1>Dashboard unavailable</h1><p role="alert">{error}</p><a className="button button-outline" href="/login?next=dashboard">Sign in</a></section></main>;
  if (!data) return <main className="share-main section-width"><section className="share-card" aria-busy="true"><p className="eyebrow">DASHBOARD</p><h1>Loading your dashboard…</h1></section></main>;
  return <div className="app-shell"><DashboardNav user={data.user} csrfToken={data.csrfToken} onSearch={setSearch}/><main className="workspace">{data.message && <div className="notice" role="status">{data.message}</div>}
    {data.shareKey && data.createdShare && <section className="share-success" aria-label="Share link created"><div><p className="eyebrow">SHARE LINK READY</p><h2>Your file is ready to share</h2><p>{data.createdShare.remainingDownloads} {data.createdShare.remainingDownloads === 1 ? 'download' : 'downloads'} left{data.createdShare.expiryDuration ? ` · Link duration: ${expiryLabels[data.createdShare.expiryDuration]}` : ''}</p>{data.createdShare.expiresAt && <p>Expires <time dateTime={data.createdShare.expiresAt}>{new Date(data.createdShare.expiresAt).toUTCString()}</time></p>}<a href={`/?key=${encodeURIComponent(data.shareKey)}`}>Open recipient view</a></div><button className="button button-orange" type="button" onClick={() => showToast(data.shareKey)}>Copy link</button></section>}
    <TransferPanels csrfToken={data.csrfToken} shares={data.shares} search={search} shareKey={data.shareKey} showToast={showToast} onCreated={(key) => { setToast('Share created'); window.setTimeout(() => setToast(''), 2500); navigate(`/dashboard?key=${encodeURIComponent(key)}`); }}/>
    <footer className="dashboard-footer"><a className="wordmark" href="/">ByteSafe</a><span>Private, secure and simple file sharing.</span><span>© {new Date().getFullYear()} ByteSafe</span></footer>
  </main>{toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}</div>;
}
