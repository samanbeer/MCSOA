import { Camera, Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ReceiveStatus } from '../types';
import { QrScanner, canScan } from './QrScanner';
import { TransferProgress } from './TransferProgress';
import { ModalBackdrop } from './ModalBackdrop';

interface ReceiveServerModalProps {
  onClose: () => void;
  onOpenServer: (id: string) => void;
}

export function ReceiveServerModal({ onClose, onOpenServer }: ReceiveServerModalProps) {
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [job, setJob] = useState<ReceiveStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const state = job?.state;
  const active = state === 'connecting' || state === 'receiving';

  useEffect(() => {
    // A transfer keeps running while this window is closed
    api
      .getTransfer()
      .then(({ receive }) => {
        if (receive?.state === 'connecting' || receive?.state === 'receiving') setJob(receive);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      api
        .getTransfer()
        .then((t) => t.receive && setJob(t.receive))
        .catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  const start = async (input: string) => {
    setScanning(false);
    setError(null);
    setJob(null);
    try {
      setJob(await api.receiveServer(input));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const cancel = async () => {
    await api.cancelReceive().catch(() => {});
    setJob(null);
  };

  const problem = error ?? (state === 'failed' ? job?.error : null);
  const choosing = !active && state !== 'done';

  return (
    <ModalBackdrop onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Receive a server" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Download size={18} color="#26b832" />
            Receive a server
          </span>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body transfer-body">
          {problem && <div className="alert-error">{problem}</div>}

          {choosing && (
            <>
              <p>
                On the device that has the server now, open MCSOA, go to <strong>Servers</strong>{' '}
                and tap <strong>Move</strong>. Both devices must be on the same Wi-Fi.
              </p>
              {scanning ? (
                <QrScanner
                  onFound={(text) => void start(text)}
                  onError={(text) => {
                    setScanning(false);
                    setError(text);
                  }}
                />
              ) : (
                canScan && (
                  <button
                    className="btn-green"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      setError(null);
                      setScanning(true);
                    }}
                  >
                    <Camera size={16} /> Scan the QR code
                  </button>
                )
              )}
              <form
                className="form-field"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.trim()) void start(code);
                }}
              >
                <label htmlFor="transfer-code">{canScan ? 'Or type the code' : 'Type the code'}</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="transfer-code"
                    className="transfer-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <button type="submit" className="btn-dark" disabled={!code.trim()}>
                    Receive
                  </button>
                </div>
              </form>
              <p className="transfer-note">
                Receive servers only from devices you trust. A server can contain plugins and mods
                that run on this device.
              </p>
            </>
          )}

          {state === 'connecting' && (
            <p>
              {job?.name
                ? `Found ${job.name}. Waiting until it stops and saves its world...`
                : 'Connecting to the other device...'}
            </p>
          )}
          {job && state === 'receiving' && (
            <>
              <TransferProgress
                label={`Receiving ${job.name}`}
                done={job.receivedBytes}
                total={job.totalBytes}
              />
              <p className="transfer-note">Keep MCSOA open on both devices.</p>
            </>
          )}
          {job && state === 'done' && (
            <>
              <p>
                <strong>{job.name} is here.</strong> The first start may take longer, because this
                device may need to download Java.
              </p>
              {job.warning && <div className="alert-error">{job.warning}</div>}
            </>
          )}
        </div>

        <div className="modal-footer">
          {active && (
            <button className="btn-outline" onClick={() => void cancel()}>
              Cancel
            </button>
          )}
          {state === 'done' && job?.serverId ? (
            <button
              className="btn-green"
              onClick={() => {
                onOpenServer(job.serverId!);
                onClose();
              }}
            >
              Open the server
            </button>
          ) : (
            <button className="btn-dark" onClick={onClose}>
              {active ? 'Hide' : 'Close'}
            </button>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}
