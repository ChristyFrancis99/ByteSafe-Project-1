import { useEffect } from 'react';
import { Link } from 'react-router-dom';

export default function Waiting() {
  useEffect(() => {
    document.title = 'Waiting for confirmation · ByteSafe';
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/css/dashboard.css'; document.head.append(link);
    return () => link.remove();
  }, []);
  return <main className="page-content"><p className="eyebrow">BYTESAFE ACCOUNT</p><h1>Waiting for confirmation</h1><p className="page-description">Your registration request was received. You can sign in after an administrator approves your account.</p><p style={{ marginTop: 24 }}><Link className="button button-outline" to="/login">Return to sign in</Link></p></main>;
}
