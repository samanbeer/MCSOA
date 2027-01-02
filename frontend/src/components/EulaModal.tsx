import { Check, ExternalLink, FileText, ShieldCheck, X } from 'lucide-react';
import type { ServerView } from '../types';
import { ModalBackdrop } from './ModalBackdrop';

interface EulaModalProps {
  server: ServerView;
  onAccept: () => void;
  onClose: () => void;
}

export function EulaModal({ server, onAccept, onClose }: EulaModalProps) {
  return (
    <ModalBackdrop onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={19} color="#34d042" />
            Minecraft EULA Agreement
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: 14, color: '#374151', lineHeight: 1.6 }}>
            Before starting <strong>{server.name}</strong> for the first time,
            you must agree to the{' '}
            <strong>Minecraft End User License Agreement (EULA)</strong>.
          </p>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              background: '#f5f7fa',
              border: '1px solid #e2e7ef',
              borderRadius: 8,
              padding: 12,
            }}
          >
            <a
              href={`/api/servers/${server.id}/eula/raw`}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                color: '#166534',
                fontWeight: 700,
                fontSize: 13.5,
                textDecoration: 'none',
              }}
            >
              <FileText size={15} />
              Open server eula.txt
              <ExternalLink size={13} />
            </a>
            <a
              href="https://aka.ms/MinecraftEULA"
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                color: '#2563eb',
                fontWeight: 700,
                fontSize: 13.5,
                textDecoration: 'none',
              }}
            >
              <ExternalLink size={15} />
              Read official Mojang Minecraft EULA (aka.ms/MinecraftEULA)
            </a>
          </div>

          <p style={{ fontSize: 12.5, color: '#5d6673', lineHeight: 1.5 }}>
            By clicking <strong>Yes, I accept</strong>, MCSOA will set{' '}
            <code>eula=true</code> in <code>eula.txt</code> and start your
            server.
          </p>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-green" onClick={onAccept}>
            <Check size={15} />
            Yes, I accept &amp; Start
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
