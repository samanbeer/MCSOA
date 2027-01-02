import { Check, Copy, Smartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { SendStatus, ServerView } from '../types';
import { QrCode } from './QrCode';
import { TransferProgress } from './TransferProgress';
import { ModalBackdrop } from './ModalBackdrop';

interface MoveServerModalProps {
  server: ServerView;
  onClose: () => void;
  onDeleted: (id: string) => void;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function MoveServerModal({ server, onClose, onDeleted }: MoveServerModalProps) {
  const [send, setSend] = useState<SendStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = server.status === 'online' || server.status === 'starting';

  const createCode = async () => {
    setError(null);
    setSend(null);
    try {
      setSend(await api.sendServer(server.id));
    } catch (err) {
      setError(message(err));
    }
  };

  useEffect(() => {
    let closed = false;
    void (async () => {
      // A transfer keeps running while this window is closed
      const known = await api.getTransfer().catch(() => null);
      if (closed) return;
      if (known?.send?.serverId === server.id && known.send.state === 'sending') {
        setSend(known.send);
      } else {
        await createCode();
      }
    })();
    return () => {
      closed = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id]);

  const state = send?.state;
  const active = state !== undefined && state !== 'done' && state !== 'failed';
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      api
        .getTransfer()
        .then((t) => t.send && setSend(t.send))
        .catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  const close = () => {
    if (state === 'waiting' || state === 'connected') void api.cancelSend().catch(() => {});
    onClose();
  };

  const stopSending = async () => {
    await api.cancelSend().catch(() => {});
    onClose();
  };

  const deleteHere = async () => {
    setBusy(true);
    try {
      await api.deleteServer(server.id);
      onDeleted(server.id);
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  const problem = error ?? (state === 'failed' ? send?.error : null);

  return (
    <ModalBackdrop onClick={close}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Move server" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={18} color="#26b832" />
            Move {server.name}
          </span>
          <button
            onClick={close}
            aria-label="Close"
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body transfer-body">
          {problem && <div className="alert-error">{problem}</div>}
          {!send && !problem && <p>Creating the code...</p>}

          {send && (state === 'waiting' || state === 'connected') && (
            <>
              <p>
                On the other device open MCSOA, go to <strong>Servers → Receive</strong> and scan
                this code. Both devices must be on the same Wi-Fi.
              </p>
              <div style={{ textAlign: 'center' }}>
                <QrCode
                  value={`https://www.mcsoa.party/move#${send.code}`}
                  label="QR code for the other device"
                />
              </div>
              <div className="transfer-code">
                <span>{send.code}</span>
                <button
                  className="btn-outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(send.code);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="transfer-note">
                {state === 'connected'
                  ? 'Connected. Stopping the server and getting the files ready...'
                  : `No camera? Type the code there instead. It works once, for 10 minutes. Show it only to your own device, it gives access to the whole server.${
                      running ? ' The server stops when the other device connects.' : ''
                    }`}
              </p>
            </>
          )}

          {send && (state === 'sending' || state === 'sent') && (
            <>
              <TransferProgress
                label={state === 'sent' ? 'Finishing...' : `Sending to ${send.peerName ?? 'the other device'}`}
                done={send.sentBytes}
                total={send.totalBytes}
              />
              <p className="transfer-note">Keep MCSOA open on both devices.</p>
            </>
          )}

          {state === 'done' && (
            <>
              <p>
                <strong>{server.name} is on {send?.peerName ?? 'the other device'} now.</strong>{' '}
                Start it there. If it had a public address, the address moved with it.
              </p>
              <p className="transfer-note">
                The old copy is still here. Do not play on both, their worlds would differ. You can
                delete it once you have checked that everything works on the other device. Backups
                stay on this device until you delete them.
              </p>
            </>
          )}
        </div>

        <div className="modal-footer">
          {state === 'done' ? (
            <>
              <button className="btn-danger" onClick={() => void deleteHere()} disabled={busy}>
                Delete the old copy
              </button>
              <button className="btn-green" onClick={onClose}>
                Keep it
              </button>
            </>
          ) : state === 'sending' ? (
            <>
              <button className="btn-outline" onClick={() => void stopSending()}>
                Stop sending
              </button>
              <button className="btn-dark" onClick={close}>
                Hide
              </button>
            </>
          ) : (
            <>
              {problem && (
                <button className="btn-green" onClick={() => void createCode()}>
                  New code
                </button>
              )}
              <button className="btn-dark" onClick={close}>
                Close
              </button>
            </>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}
