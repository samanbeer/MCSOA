import { Lock } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';

interface LoginScreenProps {
  /** No user exists yet: create the first admin instead of signing in. */
  setup: boolean;
  onSignedIn: () => Promise<void>;
}

export function LoginScreen({ setup, onSignedIn }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (setup) await api.setupAdmin(username.trim(), password, code);
      else await api.login(username.trim(), password);
      await onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#111214',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
    >
      <form className="modal-card" style={{ maxWidth: 400 }} onSubmit={handleSubmit}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={18} color="#26b832" />
            {setup ? 'Set up MCSOA' : 'Sign in to MCSOA'}
          </span>
        </div>
        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}
          {setup && (
            <>
              <p className="option-desc" style={{ marginTop: 0 }}>
                Create the admin account for this panel. The setup code is on the device running
                MCSOA, in <code>data/setup-code.txt</code> and in its startup log. You can also open
                the panel on that device and add a user under Access.
              </p>
              <div className="form-field">
                <label htmlFor="setup-code">Setup code</label>
                <input
                  id="setup-code"
                  className="option-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  required
                  autoFocus
                />
              </div>
            </>
          )}
          <div className="form-field">
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              className="option-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              autoFocus={!setup}
            />
          </div>
          <div className="form-field">
            <label htmlFor="login-password">Password{setup ? ' (min 8 chars)' : ''}</label>
            <input
              id="login-password"
              type="password"
              className="option-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={setup ? 'new-password' : 'current-password'}
              minLength={setup ? 8 : undefined}
              required
            />
          </div>
        </div>
        <div className="modal-footer">
          <button
            type="submit"
            className="btn-green"
            style={{ width: '100%', justifyContent: 'center' }}
          >
            {setup ? 'Create admin' : 'Sign In'}
          </button>
        </div>
      </form>
    </div>
  );
}
