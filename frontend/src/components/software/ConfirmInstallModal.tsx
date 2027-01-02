import { Download } from 'lucide-react';
import type { ServerView, SoftwareId } from '../../types';
import { ModalBackdrop } from '../ModalBackdrop';

export interface InstallTarget {
  software: SoftwareId;
  version: string;
  /** Delete the world, mods and plugins first. */
  reinstall: boolean;
}

interface ConfirmInstallModalProps {
  server: ServerView;
  target: InstallTarget;
  onChange: (target: InstallTarget) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmInstallModal({
  server,
  target,
  onChange,
  onConfirm,
  onCancel,
}: ConfirmInstallModalProps) {
  return (
    <ModalBackdrop onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>
            Install {target.software.toUpperCase()}{' '}
            {target.version}
          </span>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: 14, color: '#5d6673', lineHeight: 1.55 }}>
            You are switching{' '}
            <strong>{server.name}</strong> from{' '}
            <strong>
              {server.software.toUpperCase()} {server.version}
            </strong>{' '}
            to{' '}
            <strong>
              {target.software.toUpperCase()} {target.version}
            </strong>
            .
          </p>

          <label
            className="option-card"
            style={{
              cursor: 'pointer',
              borderColor: target.reinstall ? '#e5242b' : '#e2e7ef',
              background: target.reinstall ? '#fef2f2' : '#fff',
            }}
          >
            <div style={{ flex: 1 }}>
              <div className="option-label" style={{ color: target.reinstall ? '#991b1b' : undefined }}>
                Reinstall server (reset world, mods &amp; plugins)
              </div>
              <div className="option-desc">
                Recommended when changing software (e.g. Forge → Vanilla) so old world &amp; mods do not carry over. Your port and server.properties are kept.
              </div>
            </div>
            <input
              type="checkbox"
              checked={target.reinstall}
              onChange={(e) => onChange({ ...target, reinstall: e.target.checked })}
              style={{ width: 20, height: 20, accentColor: '#e5242b' }}
            />
          </label>
        </div>
        <div className="modal-footer">
          <button
            className="btn-outline"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            className={target.reinstall ? 'btn-danger' : 'btn-green'}
            onClick={onConfirm}
          >
            <Download size={14} />
            {target.reinstall
              ? 'Wipe & Install'
              : 'Install (Keep World)'}
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
