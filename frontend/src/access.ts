import { createContext, useContext } from 'react';
import type { AuthUser, NavTab, Permission } from './types';

export interface Access {
  isAdmin: boolean;
  isViewer: boolean;
  /** May change things that need this permission. */
  can: (permission: Permission) => boolean;
  /** May open the page. Viewers may look at most of them without changing anything. */
  canOpen: (tab: NavTab) => boolean;
}

const TAB_PERMISSION: Partial<Record<NavTab, Permission>> = {
  console: 'console',
  log: 'log',
  options: 'options',
  software: 'software',
  content: 'content',
  worlds: 'worlds',
  players: 'players',
  tunnels: 'tunnel',
  files: 'files',
  backups: 'backups',
};

/** The backend enforces all of this. Here it only decides what is worth showing. */
export function describeAccess(user: AuthUser | null): Access {
  const isAdmin = !user || user.role === 'admin';
  const can = (permission: Permission) =>
    isAdmin || Boolean(user.permissions?.includes(permission));
  return {
    isAdmin,
    isViewer: user?.role === 'viewer',
    can,
    canOpen: (tab) => {
      if (tab === 'access') return isAdmin;
      const needed = TAB_PERMISSION[tab];
      if (!needed) return true;
      return user?.role === 'viewer' ? needed !== 'files' : can(needed);
    },
  };
}

/** Without a login there is no user, and this device may do everything. */
export const AccessContext = createContext<Access>(describeAccess(null));

export const useAccess = () => useContext(AccessContext);
