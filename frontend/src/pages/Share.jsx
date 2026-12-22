import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { downloadPackage, readShare } from '../services/transfers.js';
import { openFile } from '../services/fileCrypto.js';

export function ReceiveForm({ initialLink = '' }) {
  const [share, setShare] = useState(null);
  const [progress, setProgress] = useState(initialLink ? 'Checking link…' : '');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [encrypted, setEncrypted] = useState(null);
  const lookup = useRef(null);

  useEffect(() => {
    if (!initialLink) return;
    history.replaceState(history.state, '', location.pathname);
    let active = true;
    lookup.current ??= readShare(initialLink);
    lookup.current
      .then(data => { if (active) setShare(data); })
      .catch(cause => { if (active) setError(cause.message); })
      .finally(() => { if (active) setProgress(''); });
    return () => { active = false; };
  }, [initialLink]);

  useEffect(() => {
    if (!result) return;
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.download = result.name;
    anchor.click();
    return () => URL.revokeObjectURL(result.url);
  }, [result]);

  async function receive(event) {
    event.preventDefault();
    if (progress) return;
    const form = event.currentTarget;
    const password = form.accessCode.value;
    form.accessCode.value = '';
    setError('');
    try {
      setProgress('Checking link…');
      const details = share || await readShare(form.shareLink.value.trim());
      let bytes = encrypted;
      if (!bytes) {
        setProgress('Downloading…');
        bytes = await downloadPackage(details);
        setEncrypted(bytes);
        setShare(details);
      }
      setProgress('Decrypting…');
      const { name, blob } = await openFile(bytes, password, details.secret, details.salt);
      setEncrypted(null);
      setShare(null);
      setResult({ name, url: URL.createObjectURL(blob) });
    } catch (cause) {
      setError(cause.name === 'OperationError'
        ? 'Wrong passcode or damaged file. Retry here without using another download.'
        : cause.message);
    } finally {
      setProgress('');
    }
  }

  if (result) return <div className="transfer-form">
    <h3 role="status">File decrypted</h3>
    <p>{result.name}</p>
    <div className="transfer-actions">
      <a className="button button-orange" href={result.url} download={result.name}>Save again</a>
      <button type="button" className="button button-outline" onClick={() => setResult(null)}>Receive another file</button>
    </div>
  </div>;

  return <form className="transfer-form" onSubmit={receive} autoComplete="off">
    {!share && (!initialLink || !progress) && <label className="home-transfer-name">Share link
      <input id="shareLink" type="text" placeholder="Paste the full ByteSafe link, including #" spellCheck="false" required disabled={!!progress}/>
    </label>}
    {share && !encrypted && <p>Available until {new Date(share.expiresAt).toLocaleString()}</p>}
    <label className="home-transfer-name">Passcode
      <input id="accessCode" type="password" placeholder="Enter the sender’s passcode" autoComplete="off" required disabled={!!progress}/>
    </label>
    {error && <p className="home-transfer-error" role="alert">{error}</p>}
    {!encrypted && <p>Starting a download uses one slot. If you mistype the passcode, retry in this tab.</p>}
    <div className="transfer-actions">
      <button type="submit" className="button button-orange" disabled={!!progress}>
        {progress || (encrypted ? 'Retry decryption' : 'Decrypt & download')}
      </button>
      {share && !progress && <button type="button" className="button button-outline" onClick={() => {
        setEncrypted(null);
        setShare(null);
        setError('');
      }}>Use another link</button>}
    </div>
  </form>;
}

export default function Share() {
  const { fileId } = useParams();
  const [entry, setEntry] = useState(() => ({ link: fileId ? window.location.href : '', id: 0 }));
  useEffect(() => {
    const title = document.title;
    document.body.classList.add('share-page');
    document.title = 'Shared file · ByteSafe';
    function reopen(event) {
      setEntry(previous => ({ link: event.newURL, id: previous.id + 1 }));
    }
    window.addEventListener('hashchange', reopen);
    return () => {
      window.removeEventListener('hashchange', reopen);
      document.body.classList.remove('share-page');
      document.title = title;
    };
  }, []);

  return <>
    <header className="site-header"><div className="site-nav-wrap">
      <Link className="wordmark" to="/">ByteSafe</Link><Link className="text-link" to="/">Home</Link>
    </div></header>
    <main className="share-main section-width">
      <section className="share-card">
        <p className="eyebrow">BYTESAFE SHARE LINK</p>
        <h1>Receive a file</h1>
        <ReceiveForm key={entry.id} initialLink={entry.link}/>
        <p className="share-disclosure">Your browser decrypts the file and its name on this device. The passcode stays in your browser.</p>
      </section>
    </main>
    <footer className="site-footer"><div className="section-width footer-inner">
      <Link className="wordmark" to="/">ByteSafe</Link><p className="copyright">© {new Date().getFullYear()} ByteSafe</p>
    </div></footer>
  </>;
}
