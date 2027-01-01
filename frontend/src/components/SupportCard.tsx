import { Heart } from 'lucide-react';

/** Redirects to the donation page, so the platform can change without updating the apps. */
export const SUPPORT_URL = 'https://www.mcsoa.party/support';

export function SupportCard() {
  return (
    <div className="option-card" style={{ margin: '20px 0' }}>
      <div style={{ flex: '1 1 260px' }}>
        <div className="option-label">MCSOA is free for you, but not for me</div>
        <div className="option-desc">
          I pay for the server and the domain behind the free public addresses myself. If MCSOA is
          useful to you, €1 is more than enough.
        </div>
      </div>
      <a className="btn-green" href={SUPPORT_URL} target="_blank" rel="noreferrer">
        <Heart size={14} /> Support
      </a>
    </div>
  );
}
