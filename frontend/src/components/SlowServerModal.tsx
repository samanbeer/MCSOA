import { Gauge, Loader2, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAccess } from '../access';
import { api } from '../api';
import { ConnectionCheck } from './ConnectionCheck';
import type { PhoneApp, ServerView, Slowness } from '../types';

interface SlowServerModalProps {
  server: ServerView;
  onClose: () => void;
}

const REFRESH_MS = 8000;
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function SlowServerModal({ server, onClose }: SlowServerModalProps) {
  const { can, isAdmin } = useAccess();
  const [result, setResult] = useState<Slowness | null>(null);
  const [apps, setApps] = useState<PhoneApp[] | null>(null);
  const [loadingApps, setLoadingApps] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const phone = window.McsoaAndroid;

  useEffect(() => {
    const load = () =>
      api
        .getSlowness(server.id)
        .then(setResult)
        .catch((err) => setError(message(err)));
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [server.id]);

  const loadApps = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingApps(true);
    try {
      const res = await api.getPhoneApps();
      setApps(res.available ? res.apps : null);
    } catch (err) {
      setError(message(err));
    } finally {
      setLoadingApps(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
    } catch (err) {
      setError(message(err));
    }
  };

  const lowerDistance = () =>
    run(
      () =>
        api.saveOptions(server.id, {
          properties: {
            'view-distance': String(result!.suggested.viewDistance),
            'simulation-distance': String(result!.suggested.simulationDistance),
          },
        }),
      'Saved. Restart the server to use it.'
    );

  const stopApp = async (app: PhoneApp) => {
    await run(
      () => api.stopPhoneApp(app.package),
      `${app.package} was stopped. Android may start some apps again by itself.`
    );
    await loadApps();
  };

  // The animated page would cut off a window placed inside it
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Why does it lag?"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Gauge size={18} color="#26b832" />
            Why does it lag?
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
          {error && <div className="alert-error">{error}</div>}
          {notice && <div className="slow-notice">{notice}</div>}
          {!result && !error && <p>Measuring...</p>}
          {result && result.tps === null && (
            <p>Start the server and come back in a minute. It is measured while it runs.</p>
          )}
          {result && result.tps !== null && (
            <p>
              The server runs at <strong>{result.tps} TPS</strong>, smooth is 20.
            </p>
          )}

          <ConnectionCheck />

          {phone?.isPowerSaveMode?.() && (
            <div className="slow-cause">
              <strong>Battery saver is on</strong>
              <p>It slows the whole phone down. Turn it off while the server runs.</p>
            </div>
          )}
          {result?.causes.map((cause) => (
            <div key={cause.id} className="slow-cause">
              <strong>{cause.title}</strong>
              <p>{cause.advice}</p>
              {cause.id === 'distance' && can('options') && (
                <button className="btn-green" onClick={() => void lowerDistance()}>
                  Use {result.suggested.viewDistance} and {result.suggested.simulationDistance}
                </button>
              )}
              {(cause.id === 'memory' || cause.id === 'cpu') && !apps && phone?.openAppList && (
                <button className="btn-outline" onClick={() => phone.openAppList!()}>
                  Open the list of apps
                </button>
              )}
            </div>
          ))}

          {apps && (
            <section>
              <div className="slow-apps-head">
                <strong>Running apps</strong>
                <button className="btn-outline" onClick={() => void loadApps()} disabled={loadingApps}>
                  {loadingApps ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                  Refresh
                </button>
              </div>
              <p className="transfer-note">
                Stopping an app can lose unsaved work in it, and you get no notifications from it
                until it runs again.
              </p>
              {apps.length === 0 && <p>No other app uses much.</p>}
              {apps.map((app) => (
                <div key={app.package} className="slow-app">
                  <div>
                    <strong>{app.package}</strong>
                    <small>
                      {app.cpuPercent} % CPU, {app.memoryMb} MB
                    </small>
                  </div>
                  {app.canStop ? (
                    <button
                      className="btn-danger"
                      onClick={() => void stopApp(app)}
                      disabled={loadingApps}
                      aria-label={`Stop ${app.package}`}
                    >
                      Stop
                    </button>
                  ) : (
                    <span>In use</span>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn-dark" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
