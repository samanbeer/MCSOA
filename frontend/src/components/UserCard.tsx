import { Check, FolderOpen, Pencil, Power, Save, SlidersHorizontal, Trash2, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import type { AuthUser, Permission } from '../types';

interface PermissionInfo {
  id: Permission;
  label: string;
  note?: string;
}

const GROUPS: Array<{ title: string; icon: React.ReactNode; items: PermissionInfo[] }> = [
  {
    title: 'Control',
    icon: <Power size={17} />,
    items: [
      { id: 'start', label: 'Start' },
      { id: 'stop', label: 'Stop / Restart' },
      { id: 'console', label: 'Console', note: 'Any command, even making someone an operator' },
      { id: 'log', label: 'Log' },
      { id: 'players', label: 'Players' },
    ],
  },
  {
    title: 'Options',
    icon: <SlidersHorizontal size={17} />,
    items: [
      { id: 'options', label: 'Options' },
      { id: 'tunnel', label: 'Public IP' },
      { id: 'create', label: 'Create servers' },
      { id: 'delete', label: 'Delete servers' },
      { id: 'storage', label: 'Free up storage', note: 'Can delete backups and Java' },
    ],
  },
  {
    title: 'Files',
    icon: <FolderOpen size={17} />,
    items: [
      { id: 'files', label: 'Files', note: 'Includes passwords in settings files' },
      { id: 'worlds', label: 'Worlds' },
      { id: 'content', label: 'Content' },
      { id: 'backups', label: 'Backups' },
      { id: 'software', label: 'Software' },
    ],
  },
];

const ALL = GROUPS.flatMap((g) => g.items);

const ROLES: Array<{ id: AuthUser['role']; label: string; text: string }> = [
  { id: 'admin', label: 'Admin', text: 'Can do everything, including managing users and moving servers.' },
  { id: 'operator', label: 'Custom', text: '' },
  { id: 'viewer', label: 'Viewer', text: 'Can look at everything except files, but cannot change anything.' },
];

function summary(user: AuthUser): string {
  if (user.role === 'admin') return 'Can do everything';
  if (user.role === 'viewer') return 'Can only look';
  const allowed = ALL.filter((p) => user.permissions?.includes(p.id));
  if (allowed.length === 0) return 'Nothing allowed yet';
  if (allowed.length === ALL.length) return 'Everything except managing users';
  const names = allowed.slice(0, 3).map((p) => p.label).join(', ');
  return allowed.length > 3 ? `${names} and ${allowed.length - 3} more` : names;
}

interface UserCardProps {
  user: AuthUser;
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSave: (role: AuthUser['role'], permissions: Permission[]) => Promise<void>;
  onDelete: () => void;
}

export function UserCard({ user, editing, onEdit, onClose, onSave, onDelete }: UserCardProps) {
  return (
    <div className="user-card">
      {editing ? (
        <UserEditor user={user} onClose={onClose} onSave={onSave} onDelete={onDelete} />
      ) : (
        <div className="user-head">
          <UserName user={user} />
          <div className="user-actions">
            <button className="btn-dark" onClick={onEdit}>
              <Pencil size={14} /> Permissions
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function UserName({ user }: { user: AuthUser }) {
  return (
    <div className="user-name">
      <span className="user-avatar">
        <UserRound size={20} />
      </span>
      <div>
        <strong>{user.username}</strong>
        <small>{summary(user)}</small>
      </div>
    </div>
  );
}

function UserEditor({ user, onClose, onSave, onDelete }: Omit<UserCardProps, 'editing' | 'onEdit'>) {
  const [role, setRole] = useState(user.role);
  const [allowed, setAllowed] = useState<Set<Permission>>(
    () => new Set(user.role === 'operator' ? user.permissions : [])
  );
  const [saving, setSaving] = useState(false);

  const toggle = (id: Permission) =>
    setAllowed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    await onSave(role, [...allowed]);
    setSaving(false);
  };

  return (
    <>
      <div className="user-head">
        <UserName user={user} />
        <div className="user-actions">
          <button className="user-cancel" onClick={onClose}>
            <X size={15} /> Cancel
          </button>
          <button className="btn-green" onClick={() => void save()} disabled={saving}>
            <Save size={14} /> Save
          </button>
          <button className="btn-danger" onClick={onDelete} aria-label={`Remove ${user.username}`} title="Remove user">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="user-body">
        <div className="user-toolbar">
          <div className="user-roles" role="radiogroup" aria-label="Role">
            {ROLES.map((r) => (
              <button
                key={r.id}
                role="radio"
                aria-checked={role === r.id}
                className={role === r.id ? 'active' : ''}
                onClick={() => setRole(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
          {role === 'operator' && (
            <>
              <button className="user-pill" onClick={() => setAllowed(new Set())}>
                <X size={14} /> Deny all
              </button>
              <button className="user-pill allow" onClick={() => setAllowed(new Set(ALL.map((p) => p.id)))}>
                <Check size={14} /> Allow all
              </button>
              <span className="user-count">
                {allowed.size}/{ALL.length}
              </span>
            </>
          )}
        </div>

        {role !== 'operator' ? (
          <p className="user-role-text">{ROLES.find((r) => r.id === role)?.text}</p>
        ) : (
          <div className="perm-groups">
            {GROUPS.map((group) => (
              <section key={group.title} className="perm-group">
                <h3>
                  {group.icon}
                  {group.title}
                  <span>
                    {group.items.filter((p) => allowed.has(p.id)).length}/{group.items.length}
                  </span>
                </h3>
                {group.items.map((p) => {
                  const on = allowed.has(p.id);
                  return (
                    <button
                      key={p.id}
                      role="switch"
                      aria-checked={on}
                      aria-label={p.label}
                      className="perm-row"
                      onClick={() => toggle(p.id)}
                    >
                      <span>
                        {p.label}
                        {p.note && <small>{p.note}</small>}
                      </span>
                      <span className={`perm-switch ${on ? 'on' : ''}`} aria-hidden="true">
                        <i>{on ? <Check size={15} strokeWidth={3} /> : <X size={15} strokeWidth={3} />}</i>
                      </span>
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
