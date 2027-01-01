import { Heart } from 'lucide-react';

/** Redirects to the donation page, so the platform can change without updating the apps. */
export const SUPPORT_URL = 'https://www.mcsoa.party/support';

export function SupportCard() {
  return (
    <div className="option-card" style={{ margin: '20px 0' }}>
      <div style={{ flex: '1 1 260px' }}>
        <div className="option-label">Enjoying MCSOA?</div>
        <div className="option-desc">
          Thank you for using it! If you like, you can help me keep the free public addresses
          running. €1 is more than enough, and it is perfectly fine if you would rather not.
        </div>
      </div>
      <a className="btn-green" href={SUPPORT_URL} target="_blank" rel="noreferrer">
        <Heart size={14} /> Support
      </a>
    </div>
  );
}
