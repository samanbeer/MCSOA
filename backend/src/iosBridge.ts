/**
 * Calls to the iOS app, which runs Java inside its own process. The token proves that a call
 * comes from this backend; without it any other app or web page on the device could send commands
 * to the Minecraft server. The app requires the token when it finds this file in the Core.
 */
const token = process.env.MCSOA_IOS_BRIDGE_TOKEN ?? '';
delete process.env.MCSOA_IOS_BRIDGE_TOKEN;

export function bridgeFetch(url: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'X-MCSOA-Bridge': token };
  if (body === undefined) return fetch(url, { headers });
  headers['Content-Type'] = 'application/json';
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
}
