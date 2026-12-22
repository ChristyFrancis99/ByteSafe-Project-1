import { useRef, useState } from 'react';
import { createShare } from '../services/transfers.js';
import { maxBytes } from '../services/fileCrypto.js';

function fileSize(bytes) {
  if (bytes < 1024) return bytes + ' bytes';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / 1048576).toFixed(2) + ' MiB';
}

export default function UploadForm() {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [link, setLink] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const linkField = useRef(null);

  function choose(picked) {
    if (!picked || progress) return;
    const tooLarge = picked.size > maxBytes;
    setFile(tooLarge ? null : picked);
    setError(tooLarge ? 'Choose a file smaller than 50 MiB.' : '');
  }

  function drop(event) {
    event.preventDefault();
    event.currentTarget.classList.remove('is-dragging');
    choose(event.dataTransfer.files[0]);
  }

  async function upload(event) {
    event.preventDefault();
    if (progress) return;
    if (!file) return setError('Choose a file first.');
    const form = event.currentTarget;
    setError('');
    try {
      const url = await createShare(file, form.passcode.value, form.limit.value, form.expiry.value, setProgress);
      form.reset();
      setFile(null);
      setLink(url);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setProgress('');
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus('Link copied.');
    } catch {
      linkField.current.select();
      setCopyStatus('Copy the selected link manually.');
    }
  }

  if (link) return <div className="transfer-form">
    <h3 role="status">Your link is ready</h3>
    <label className="home-transfer-name">Share link
      <input ref={linkField} readOnly value={link} onFocus={e => e.target.select()}/>
    </label>
    <p>Copy the entire link before leaving. Send the passcode separately.</p>
    {['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
      <p>This local link works on devices running ByteSafe at this address with the same database.</p>}
    <div className="transfer-actions">
      <button className="button button-orange" type="button" onClick={copy}>Copy link</button>
      <button className="button button-outline" type="button" onClick={() => { setLink(''); setCopyStatus(''); }}>Send another file</button>
      <span role="status">{copyStatus}</span>
    </div>
  </div>;

  return <form className="transfer-form" onSubmit={upload} autoComplete="off">
    <label className="home-transfer-file" htmlFor="home-transfer-file"
      onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('is-dragging'); }}
      onDragLeave={e => e.currentTarget.classList.remove('is-dragging')} onDrop={drop}>
      <span className="home-transfer-upload-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
      <strong id="home-transfer-file-name">{file?.name || 'Choose a file or drag it here'}</strong>
      <span>{file ? fileSize(file.size) : 'Any format'} · 50 MiB maximum after encryption</span>
      <span className="home-transfer-browse">Browse files</span>
      <input id="home-transfer-file" type="file" disabled={!!progress} onChange={e => { choose(e.target.files[0]); e.target.value = ''; }}/>
    </label>
    <label className="home-transfer-name">Passcode
      <input id="passcode" type="password" autoComplete="new-password" placeholder="Choose a long, unique passcode" required disabled={!!progress}/>
    </label>
    <div className="home-transfer-options">
      <label>Download limit
        <select id="home-transfer-limit" name="limit" disabled={!!progress}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} {n === 1 ? 'download' : 'downloads'}</option>)}
        </select>
      </label>
      <label>Expires in
        <select name="expiry" defaultValue="24h" disabled={!!progress}>
          <option value="1h">1 hour</option><option value="24h">24 hours</option><option value="7d">7 days</option>
        </select>
      </label>
      <button className="button button-orange" type="submit" disabled={!!progress}>{progress || 'Create share link'}</button>
    </div>
    {error && <p className="home-transfer-error" role="alert">{error}</p>}
  </form>;
}
