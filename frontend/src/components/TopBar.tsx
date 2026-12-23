import {
  Cpu,
  Download,
  HardDrive,
  MemoryStick,
  Menu,
  Server,
  Terminal,
  X,
} from 'lucide-react';
import type { NavTab, SystemStats } from '../types';

interface TopBarProps {
  system: SystemStats | null;
  activeTab: NavTab;
  mobileMenuOpen: boolean;
  canInstallPwa: boolean;
  onToggleMobileMenu: () => void;
  onInstallPwa: () => void;
  onSelectServers: () => void;
  onSelectTaskManager: () => void;
  onGoHome: () => void;
}

export function TopBar({
  system,
  activeTab,
  mobileMenuOpen,
  canInstallPwa,
  onToggleMobileMenu,
  onInstallPwa,
  onSelectServers,
  onSelectTaskManager,
  onGoHome,
}: TopBarProps) {
  const ramUsedGb = system ? (system.memUsedMb / 1024).toFixed(1) : '—';
  const ramTotalGb = system ? (system.memTotalMb / 1024).toFixed(1) : '—';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onToggleMobileMenu}
          aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <button
          className="brand"
          onClick={onGoHome}
          title="MCSOA — Minecraft Server On Anything"
        >
          <span className="brand-mark">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2L20.5 7V17L12 22L3.5 17V7L12 2Z"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="3" fill="currentColor" />
            </svg>
          </span>
          <span>MCSOA</span>
        </button>
      </div>

      {system && (
        <button
          type="button"
          className="sys-pill"
          onClick={onSelectTaskManager}
          title="Open Task Manager — Click to view live charts & device specs"
        >
          <span className="status-dot online" />
          <span className="sys-metric">
            <Cpu size={14} color="#34d042" />
            {system.cpuPercent}%
          </span>
          <span className="sys-metric">
            <MemoryStick size={14} color="#34d042" />
            {ramUsedGb}/{ramTotalGb} GB
          </span>
          <span className="sys-metric">
            <HardDrive size={14} color="#34d042" />
            {system.diskFreeGb} GB free
          </span>
          <span className="sys-badge">{system.runtime}</span>
        </button>
      )}

      <div className="topbar-right">
        {canInstallPwa && (
          <button
            type="button"
            className="btn-green"
            style={{ padding: '6px 11px', fontSize: 12.5 }}
            onClick={onInstallPwa}
            title="Install MCSOA as an app"
          >
            <Download size={14} />
            <span className="hide-xs">Install</span>
          </button>
        )}

        <button
          className={`topbar-btn ${activeTab === 'servers' ? 'active' : ''}`}
          onClick={onSelectServers}
        >
          <Server size={15} />
          <span className="hide-xs">Servers</span>
        </button>

        {system && (
          <div className="topbar-btn hide-mobile" style={{ cursor: 'default' }}>
            <Terminal size={14} color="#26b832" />
            <span>{system.lanIp}</span>
          </div>
        )}
      </div>
    </header>
  );
}
