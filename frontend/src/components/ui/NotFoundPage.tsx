import { Link } from 'react-router-dom';
import { SeoHead } from './SeoHead';

export function NotFoundPage() {
  return <div className="container section" style={{ textAlign: 'center' }}>
    <SeoHead title="Page not found" noIndex />
    <div className="eyebrow">404</div>
    <h1>Page not found</h1>
    <p>The page you requested does not exist or has been moved.</p>
    <Link to="/" className="btn btn-filled">Return Home</Link>
  </div>;
}
