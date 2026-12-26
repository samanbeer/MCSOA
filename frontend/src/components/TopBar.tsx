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
          <span className="brand-mark" style={{ background: '#141a21' }}>
            <svg width="22" height="22" viewBox="0 0 120 120" fill="none">
              <polygon points="60,16 100,39 60,62 20,39" fill="#4ADE80" />
              <polygon points="48,30 58,36 48,42 38,36" fill="#22C55E" />
              <polygon points="20,39 60,62 60,104 20,81" fill="#8B5A2B" />
              <polygon points="20,39 60,62 60,74 20,51" fill="#22C55E" />
              <polygon points="60,62 100,39 100,81 60,104" fill="#6B421E" />
              <polygon points="60,62 100,39 100,51 60,74" fill="#16A34A" />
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
          <span>Servers</span>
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
