import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import { SeoHead } from './SeoHead';

export function NotFoundPage() {
  return (
    <div className="auth-page">
      <SeoHead title="Page not found" noIndex />
      <div className="auth-card animate-in" style={{ textAlign: 'center', maxWidth: 500 }}>
        <div className="eyebrow">404 Error</div>
        <h1 style={{ fontSize: 'clamp(1.85rem, 4vw, 2.4rem)' }}>Page not found</h1>
        <p>The page you requested does not exist or may have been moved.</p>
        <div className="flex gap-3 justify-center wrap mt-6">
          <Link to="/" className="btn btn-gradient">
            <Icon name="home" size={18} />
            Return Home
          </Link>
          <Link to="/contact" className="btn btn-outlined">
            Contact Us
          </Link>
        </div>
      </div>
    </div>
  );
}
