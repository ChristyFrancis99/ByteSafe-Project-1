import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

export function NotFound() {
  useEffect(() => { document.body.classList.add('share-page'); document.title = 'Page not found · ByteSafe'; return () => document.body.classList.remove('share-page'); }, []);
  return <main className="share-main section-width"><section className="share-card"><p className="eyebrow">404</p><h1>Page not found</h1><p>The page you requested is unavailable.</p><Link className="button button-outline" to="/">Return to Home</Link></section></main>;
}

export function ErrorPage() {
  const location = useLocation(); const message = new URLSearchParams(location.search).get('message') || 'We couldn’t complete that request';
  useEffect(() => { document.body.classList.add('share-page'); document.title = 'Error · ByteSafe'; return () => document.body.classList.remove('share-page'); }, []);
  return <main className="share-main section-width"><section className="share-card"><p className="eyebrow">REQUEST ERROR</p><h1>We couldn’t complete that request</h1><p>{message}</p><Link className="button button-outline" to="/">Return to Home</Link></section></main>;
}
