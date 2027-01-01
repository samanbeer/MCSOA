import {
  Activity,
  Archive,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cpu,
  FileText,
  FolderOpen,
  Globe,
  Heart,
  Layers,
  Power,
  Radio,
  Shield,
  SlidersHorizontal,
  Terminal,
  Users,
} from 'lucide-react';
import { useAccess } from '../access';
import { SUPPORT_URL } from './SupportCard';
import type { NavTab, ServerView } from '../types';

interface SidebarProps {
  server: ServerView | null;
  activeTab: NavTab;
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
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
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
  onSelectTab,
}: SidebarProps) {
  const { canOpen } = useAccess();
  const serverItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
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
    { id: 'content', label: 'Content', icon: <Layers size={17} /> },
    { id: 'worlds', label: 'Worlds', icon: <Globe size={17} /> },
    {
      id: 'players',
      label: 'Players',
      icon: <Users size={17} />,
      dividerBefore: true,
    },
    { id: 'access', label: 'Access', icon: <Shield size={17} /> },
    { id: 'tunnels', label: 'Public IP', icon: <Radio size={17} /> },
    {
      id: 'files',
      label: 'Files',
      icon: <FolderOpen size={17} />,
      dividerBefore: true,
    },
    { id: 'backups', label: 'Backups', icon: <Archive size={17} /> },
  ];

  const handlePick = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''} ${
          mobileOpen ? 'mobile-open' : ''
        }`}
      >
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
                {server.status === 'online' && server.tps !== null && (
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: '#9ca3af' }}>
                    {server.tps.toFixed(1)} TPS
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      )}

      <nav className="sidebar-nav">
        {server &&
          serverItems.filter((item) => canOpen(item.id)).map((item) => (
            <div key={item.id}>
              {item.dividerBefore && <div className="sidebar-divider" />}
              <button
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => handlePick(item.id)}
                title={collapsed ? item.label : undefined}
              >
                <span className="nav-icon">{item.icon}</span>
                {!collapsed && <span>{item.label}</span>}
                {!collapsed && activeTab === item.id && (
                  <ChevronRight size={15} className="nav-chevron" />
                )}
              </button>
            </div>
          ))}

        <div className="sidebar-divider" />
        <button
          className={`nav-item ${activeTab === 'taskmanager' ? 'active' : ''}`}
          onClick={() => handlePick('taskmanager')}
          title={collapsed ? 'Task Manager' : undefined}
        >
          <span className="nav-icon">
            <Activity size={17} />
          </span>
          {!collapsed && <span>Task Manager</span>}
          {!collapsed && activeTab === 'taskmanager' && (
            <ChevronRight size={15} className="nav-chevron" />
          )}
        </button>
        <a
          className="nav-item"
          href={SUPPORT_URL}
          target="_blank"
          rel="noreferrer"
          onClick={onCloseMobile}
          title={collapsed ? 'Support MCSOA' : undefined}
        >
          <span className="nav-icon">
            <Heart size={17} />
          </span>
          {!collapsed && <span>Support MCSOA</span>}
        </a>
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
    </>
  );
}
