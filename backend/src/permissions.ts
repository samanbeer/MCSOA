/** What an admin can allow to a user. Without a permission its page does not open at all. */
export const PERMISSIONS = [
  'start',
  'stop',
  'console',
  'log',
  'players',
  'options',
  'tunnel',
  'create',
  'delete',
  'storage',
  'files',
  'worlds',
  'content',
  'backups',
  'software',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Keeps known permissions only, or returns null when the value is not a list. */
export function parsePermissions(value: unknown): Permission[] | null {
  return Array.isArray(value) ? PERMISSIONS.filter((p) => value.includes(p)) : null;
}

/** 'signed-in': every user. A list: one of these permissions is enough. */
export type Requirement = 'signed-in' | 'admin' | Permission[];

const ANY_METHOD = /^/;
const READ = /^GET$/;

/** The first match decides. Under /api/servers/<id> the path starts after the id. */
const SERVER_RULES: Array<[RegExp, RegExp, Requirement]> = [
  [READ, /^(?:\/eula\/raw)?$/, 'signed-in'],
  [READ, /^\/slowness$/, 'signed-in'],
  [/^PATCH$/, /^$/, ['options', 'backups']], // The route checks each setting
  [/^DELETE$/, /^$/, ['delete']],
  [/^POST$/, /^\/(?:start|eula)$/, ['start']],
  [/^POST$/, /^\/(?:stop|restart)$/, ['stop']],
  [ANY_METHOD, /^\/(?:console|command)$/, ['console']],
  [ANY_METHOD, /^\/software$/, ['software']],
  [ANY_METHOD, /^\/logs(?:\/|$)/, ['log']],
  [ANY_METHOD, /^\/players(?:\/|$)/, ['players']],
  [ANY_METHOD, /^\/options(?:\/|$)/, ['options']],
  [ANY_METHOD, /^\/tunnel$/, ['tunnel']],
  [ANY_METHOD, /^\/files(?:\/|$)/, ['files']],
  [ANY_METHOD, /^\/worlds(?:\/|$)/, ['worlds']],
  [ANY_METHOD, /^\/backups(?:\/|$)/, ['backups']],
  // Modpacks are installed from the Software page
  [READ, /^\/content\/(?:settings|installed|search)$/, ['content', 'software']],
  [/^POST$/, /^\/content\/(?:install|upload-modpack)$/, ['content', 'software']],
  [/^PUT$/, /^\/content\/settings$/, 'admin'],
  [ANY_METHOD, /^\/content\//, ['content']],
];

const PANEL_RULES: Array<[RegExp, RegExp, Requirement]> = [
  [READ, /^\/api\/servers$/, 'signed-in'],
  [/^POST$/, /^\/api\/servers$/, ['create']],
  [READ, /^\/api\/software(?:\/|$)/, 'signed-in'],
  [READ, /^\/api\/system(?:\/telemetry|\/telemetry-settings|\/connection)?$/, 'signed-in'],
  [ANY_METHOD, /^\/api\/system\/storage(?:\/|$)/, ['storage']],
];

/** What a request needs. Anything not listed, such as a new route, is left to admins. */
export function requirementFor(rawMethod: string, reqPath: string): Requirement {
  const method = rawMethod === 'HEAD' ? 'GET' : rawMethod;
  const server = reqPath.match(/^\/api\/servers\/[^/]+(.*)$/);
  const [rules, rest] = server ? [SERVER_RULES, server[1]] : [PANEL_RULES, reqPath];
  return rules.find(([m, p]) => m.test(method) && p.test(rest))?.[2] ?? 'admin';
}
