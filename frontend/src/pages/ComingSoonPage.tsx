import { Wrench } from 'lucide-react';

interface ComingSoonPageProps {
  title: string;
  description: string;
}

export function ComingSoonPage({ title, description }: ComingSoonPageProps) {
  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">{title}</h1>
      </div>
      <div
        style={{
          background: '#1c1e21',
          color: '#fff',
          borderRadius: 8,
          padding: '44px 28px',
          textAlign: 'center',
        }}
      >
        <Wrench size={38} color="#26b832" style={{ marginBottom: 14 }} />
        <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>
          {title} — Coming in Next Iteration
        </h2>
        <p
          style={{
            color: '#9ca3af',
            fontSize: 14,
            maxWidth: 460,
            margin: '0 auto',
            lineHeight: 1.55,
          }}
        >
          {description}
        </p>
      </div>
    </div>
  );
}
