import { Activity, KeyRound, Plus, Shield, Wifi } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { UserCard } from '../components/UserCard';
import type { AuthUser, Permission } from '../types';

interface AccessPageProps {
  onLoginRequired?: () => void;
}

export function AccessPage({ onLoginRequired }: AccessPageProps) {
  const [enabled, setEnabled] = useState(false);
  const [allowLanAccess, setAllowLanAccess] = useState(true);
  const [telemetryEnabled, setTelemetryEnabled] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [lanIp, setLanIp] = useState('');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AuthUser['role']>('admin');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [res, telRes] = await Promise.all([
        api.listUsers(),
        api.getTelemetrySettings().catch(() => ({ enabled: true })),
      ]);
      setEnabled(res.enabled);
      setAllowLanAccess(res.allowLanAccess);
      setTelemetryEnabled(telRes.enabled);
      setIsMobile(res.isMobile);
      setLanIp(res.lanIp);
      setUsers(res.users);
      setRole(res.users.length > 0 ? 'operator' : 'admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createUser(username.trim(), password, role);
      setUsername('');
      setPassword('');
      if (!enabled && res.enabled) {
        onLoginRequired?.();
        return;
      }
      await load();
      if (res.user.role === 'operator') setEditingId(res.user.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggle = async () => {
    setError(null);
    try {
      const res = await api.toggleAuth(!enabled);
      setEnabled(res.enabled);
      if (res.enabled) {
        await api.logout().catch(() => {});
        onLoginRequired?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleLan = async () => {
    setError(null);
    if (!allowLanAccess && users.length === 0) {
      setError('Set a dashboard username & password below first — login is required when LAN access is enabled.');
      return;
    }
    try {
      const wasEnabled = enabled;
      const res = await api.toggleLanAccess(!allowLanAccess);
      setAllowLanAccess(res.allowLanAccess);
      setEnabled(res.enabled);
      if (!wasEnabled && res.enabled) {
        await api.logout().catch(() => {});
        onLoginRequired?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleTelemetry = async () => {
    setError(null);
    try {
      const res = await api.setTelemetryEnabled(!telemetryEnabled);
      setTelemetryEnabled(res.enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveUser = async (id: string, nextRole: AuthUser['role'], permissions: Permission[]) => {
    setError(null);
    try {
      await api.updateUser(id, nextRole, permissions);
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this user?')) return;
    try {
      await api.deleteUser(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Access</h1>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <div className="options-section">
        <div className="option-card" style={{ marginBottom: 10 }}>
          <div>
            <div className="option-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wifi size={18} color={allowLanAccess ? '#26b832' : '#6b7280'} />
              Allow Local Network (LAN) Dashboard Access
            </div>
            <div className="option-desc">
              {allowLanAccess
                ? `Other devices on your Wi-Fi can open this panel at http://${lanIp || 'this-device'}:${window.location.port || '3000'} (password login is enforced).${users.length === 0 ? ' Add an admin below first; until then only this device can use the panel.' : ''}`
                : isMobile
                ? 'Private by default on mobile — dashboard is accessible only on this device. Enabling LAN access requires a dashboard password below.'
                : 'Dashboard is accessible only from this device (localhost). Enabling LAN access requires a dashboard password below.'}
            </div>
          </div>
          <button
            type="button"
            className={`toggle-switch ${allowLanAccess ? 'on' : ''}`}
            onClick={() => void handleToggleLan()}
          />
        </div>

        <div className="option-card" style={{ marginBottom: 10 }}>
          <div>
            <div className="option-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={18} color="#26b832" />
              Require Login for Web Panel
            </div>
            <div className="option-desc">
              When enabled, anyone opening the panel must sign in with a user account below.
            </div>
          </div>
          <button
            type="button"
            className={`toggle-switch ${enabled ? 'on' : ''}`}
            onClick={() => void handleToggle()}
          />
        </div>

        <div className="option-card">
          <div>
            <div className="option-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={18} color={telemetryEnabled ? '#26b832' : '#6b7280'} />
              Anonymous Usage Statistics
            </div>
            <div className="option-desc">
              Sends an anonymous heartbeat (random ID, platform, version, and running server count — no IPs or server names) to help show live MCSOA adoption stats.
            </div>
          </div>
          <button
            type="button"
            className={`toggle-switch ${telemetryEnabled ? 'on' : ''}`}
            onClick={() => void handleToggleTelemetry()}
          />
        </div>
      </div>

      <div className="options-section">
        <div className="options-section-title">
          <KeyRound size={18} color="#26b832" />
          Panel Users ({users.length})
        </div>

        <form
          onSubmit={handleAddUser}
          style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}
        >
          <input
            className="option-input"
            style={{ flex: '1 1 160px' }}
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <input
            type="password"
            className="option-input"
            style={{ flex: '1 1 160px' }}
            placeholder="Password (min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
          />
          <select
            className="option-select"
            value={role}
            onChange={(e) => setRole(e.target.value as AuthUser['role'])}
          >
            <option value="operator">Custom (choose permissions)</option>
            <option value="viewer">Viewer (can only look)</option>
            <option value="admin">Admin (everything)</option>
          </select>
          <button type="submit" className="btn-green">
            <Plus size={15} /> Add User
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {users.length === 0 ? (
            <div className="option-card" style={{ color: '#5f6670' }}>
              No panel users yet. Add an Admin user above before enabling login.
            </div>
          ) : (
            users.map((u) => (
              <UserCard
                key={u.id}
                user={u}
                editing={editingId === u.id}
                onEdit={() => setEditingId(u.id ?? null)}
                onClose={() => setEditingId(null)}
                onSave={(nextRole, permissions) => handleSaveUser(u.id!, nextRole, permissions)}
                onDelete={() => void handleDelete(u.id!)}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
