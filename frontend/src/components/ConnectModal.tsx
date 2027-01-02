import { Check, Copy, Plug, X } from 'lucide-react';
import { useState } from 'react';
import type { ServerView } from '../types';
import { ModalBackdrop } from './ModalBackdrop';

interface ConnectModalProps {
  server: ServerView;
  onClose: () => void;
}

export function ConnectModal({ server, onClose }: ConnectModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const copyText = (field: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  };

  return (
    <ModalBackdrop onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plug size={18} color="#26b832" />
            Connect to {server.name}
          </span>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: 13.5, color: '#5f6670', lineHeight: 1.5 }}>
            Open Minecraft Java Edition (<strong>{server.version}</strong>), go
            to <strong>Multiplayer → Add Server</strong> and enter this address:
          </p>

          {server.publicDomain && (
            <div className="option-card" style={{ borderColor: '#26b832', background: '#f0fdf4' }}>
              <div>
                <div className="option-label" style={{ color: '#166534' }}>
                  Public Worldwide Address
                </div>
                <div
                  style={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: 15,
                    fontWeight: 800,
                    marginTop: 4,
                  }}
                >
                  {server.publicDomain}
                </div>
              </div>
              <button
                className="btn-green"
                onClick={() => copyText('public', server.publicDomain!)}
              >
                {copiedField === 'public' ? <Check size={15} /> : <Copy size={15} />}
                {copiedField === 'public' ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          <div className="option-card">
            <div>
              <div className="option-label">Local LAN Address</div>
              <div
                style={{
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 15,
                  fontWeight: 700,
                  marginTop: 4,
                }}
              >
                {server.lanAddress ?? server.address}
              </div>
            </div>
            <button
              className="btn-green"
              onClick={() => copyText('lan', server.lanAddress ?? server.address)}
            >
              {copiedField === 'lan' ? <Check size={15} /> : <Copy size={15} />}
              {copiedField === 'lan' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">Java Port (TCP)</div>
              <div
                style={{
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 15,
                  fontWeight: 700,
                  marginTop: 4,
                }}
              >
                {server.port}
              </div>
            </div>
            <button
              className="btn-outline"
              onClick={() => copyText('port', String(server.port))}
            >
              {copiedField === 'port' ? <Check size={15} /> : <Copy size={15} />}
              {copiedField === 'port' ? 'Copied' : 'Copy'}
            </button>
          </div>

          {server.bedrockCrossplay && (() => {
            const bPort = server.publicDomain
              ? server.bedrockPort ?? 19132
              : 19132;
            const bHost =
              server.publicDomain ||
              (server.lanAddress ?? server.address).split(':')[0];
            return (
              <div className="option-card" style={{ borderColor: '#26b832', background: '#f0fdf4' }}>
                <div>
                  <div className="option-label" style={{ color: '#166534' }}>
                    Bedrock Edition (UDP Port {bPort})
                  </div>
                  <div
                    style={{
                      fontFamily: 'JetBrains Mono, monospace',
                      fontSize: 14.5,
                      fontWeight: 700,
                      marginTop: 4,
                    }}
                  >
                    {bHost} : {bPort}
                  </div>
                </div>
                <button
                  className="btn-green"
                  onClick={() => copyText('bedrock', String(bPort))}
                >
                  {copiedField === 'bedrock' ? <Check size={15} /> : <Copy size={15} />}
                  {copiedField === 'bedrock' ? 'Copied' : 'Copy Port'}
                </button>
              </div>
            );
          })()}
        </div>

        <div className="modal-footer">
          <button className="btn-dark" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
