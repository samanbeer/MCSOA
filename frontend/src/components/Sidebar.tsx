import {
  Archive,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cpu,
  FileText,
  FolderOpen,
  Globe,
  Layers,
  Power,
  Shield,
  SlidersHorizontal,
  Terminal,
  Users,
} from 'lucide-react';
import type { NavTab, ServerView } from '../types';

interface SidebarProps {
  server: ServerView | null;
  activeTab: NavTab;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectTab: (tab: NavTab) => void;
}

const STATUS_LABELS: Record<string, string> = {
  offline: 'Offline',
  installing: 'Installing...',
  starting: 'Starting...',
  online: 'Online',
  stopping: 'Stopping...',
  crashed: 'Crashed',
};

export function Sidebar({
  server,
  activeTab,
  collapsed,
  onToggleCollapse,
  onSelectTab,
}: SidebarProps) {
  const primaryItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    soon?: boolean;
    dividerBefore?: boolean;
  }> = [
    { id: 'server', label: 'Server', icon: <Power size={17} /> },
    { id: 'console', label: 'Console', icon: <Terminal size={17} /> },
    { id: 'log', label: 'Log', icon: <FileText size={17} /> },
    {
      id: 'options',
      label: 'Options',
      icon: <SlidersHorizontal size={17} />,
      dividerBefore: true,
    },
    { id: 'software', label: 'Software', icon: <Cpu size={17} /> },
    { id: 'content', label: 'Content', icon: <Layers size={17} />, soon: true },
    { id: 'worlds', label: 'Worlds', icon: <Globe size={17} />, soon: true },
    {
      id: 'players',
      label: 'Players',
      icon: <Users size={17} />,
      soon: true,
      dividerBefore: true,
    },
    { id: 'access', label: 'Access', icon: <Shield size={17} />, soon: true },
    {
      id: 'files',
      label: 'Files',
      icon: <FolderOpen size={17} />,
      soon: true,
      dividerBefore: true,
    },
    { id: 'backups', label: 'Backups', icon: <Archive size={17} />, soon: true },
  ];

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      {server && (
        <div
          className={`sidebar-server-card ${server.status}`}
          title={`${server.name} (${STATUS_LABELS[server.status] ?? server.status})`}
        >
          {collapsed ? (
            <div style={{ display: 'grid', placeItems: 'center' }}>
              <span className={`status-dot ${server.status}`} />
            </div>
          ) : (
            <>
              <div className="sidebar-server-name">{server.name}</div>
              <div
                className="sidebar-server-status"
                style={{
                  color:
                    server.status === 'online'
                      ? '#4ade80'
                      : server.status === 'offline' || server.status === 'crashed'
                      ? '#f87171'
                      : '#fbbf24',
                }}
              >
                <span className={`status-dot ${server.status}`} />
                <span>{STATUS_LABELS[server.status] ?? server.status}</span>
              </div>
            </>
          )}
        </div>
      )}

      <nav className="sidebar-nav">
        {server ? (
          primaryItems.map((item) => (
            <div key={item.id}>
              {item.dividerBefore && <div className="sidebar-divider" />}
              <button
                className={`nav-item ${activeTab === item.id ? 'active' : ''} ${
                  item.soon ? 'muted' : ''
                }`}
                onClick={() => onSelectTab(item.id)}
                title={collapsed ? item.label : undefined}
              >
                <span className="nav-icon">{item.icon}</span>
                {!collapsed && <span>{item.label}</span>}
                {!collapsed && item.soon && (
                  <span className="nav-badge">Soon</span>
                )}
                {!collapsed && activeTab === item.id && !item.soon && (
                  <ChevronRight size={15} className="nav-chevron" />
                )}
              </button>
            </div>
          ))
        ) : (
          !collapsed && (
            <div
              style={{
                padding: '16px 12px',
                fontSize: 13,
                color: '#8b929e',
                lineHeight: 1.5,
              }}
            >
              Select or create a server to manage it.
            </div>
          )
        )}
      </nav>

      <div className="sidebar-footer">
        <button
          className="collapse-btn"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
        </button>
      </div>
    </aside>
  );
}
