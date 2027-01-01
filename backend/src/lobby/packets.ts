import crypto from 'node:crypto';
import { packet, text, varInt } from '../wake/protocol.js';
import type { Position } from './map.js';
import { type NbtCompound, networkNbt } from './nbt.js';

/** Packet numbers, which change between versions. */
interface Ids {
  login: number;
  bossBar: number;
  chat: number;
  transfer: number;
  dialog?: number;
  useItemOn: number;
}

const IDS: Array<[firstProtocol: number, Ids]> = [
  [766, { login: 43, bossBar: 10, chat: 108, transfer: 115, useItemOn: 56 }], // 1.20.5
  [768, { login: 44, bossBar: 10, chat: 115, transfer: 122, useItemOn: 58 }], // 1.21.2
  [769, { login: 44, bossBar: 10, chat: 115, transfer: 122, useItemOn: 60 }], // 1.21.4
  [770, { login: 43, bossBar: 9, chat: 114, transfer: 122, useItemOn: 62 }], // 1.21.5
  [771, { login: 43, bossBar: 9, chat: 114, transfer: 122, dialog: 133, useItemOn: 63 }], // 1.21.6
  [773, { login: 48, bossBar: 9, chat: 119, transfer: 127, dialog: 138, useItemOn: 63 }], // 1.21.9
  [775, { login: 49, bossBar: 9, chat: 121, transfer: 129, dialog: 140, useItemOn: 66 }], // 26.1
  [777, { login: 50, bossBar: 9, chat: 124, transfer: 132, dialog: 143, useItemOn: 66 }], // 26.3
  [778, { login: 51, bossBar: 10, chat: 125, transfer: 133, dialog: 144, useItemOn: 66 }], // 26.4
];
const LAST_PROTOCOL = 779; // 26.4.1
const NEW_CLICK_EVENTS = 770;

/** Null for versions that cannot be moved to another server, or that are not known yet. */
export function packetIds(protocol: number): Ids | null {
  if (protocol > LAST_PROTOCOL) return null;
  return IDS.filter(([first]) => protocol >= first).pop()?.[1] ?? null;
}

/** Servers accept moved players since 1.20.5. */
export function isLobbyVersion(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number);
  return major > 1 || minor > 20 || (minor === 20 && patch >= 5);
}

export interface Status {
  text: string;
  color: 'green' | 'yellow' | 'red';
  /** From 0 to 1. */
  progress: number;
}

const BAR_COLORS = { red: 2, green: 3, yellow: 4 };

const float = (value: number) => {
  const data = Buffer.alloc(4);
  data.writeFloatBE(value);
  return data;
};

/** The bar at the top of the screen that shows how far the server is. */
export class BossBar {
  private id = crypto.randomBytes(16);
  private shown: Status | null = null;

  constructor(private ids: Ids) {}

  private packet(action: number, ...content: Buffer[]): Buffer {
    return packet(this.ids.bossBar, this.id, varInt(action), ...content);
  }

  update(next: Status): Buffer[] {
    const title = networkNbt({ text: next.text, color: next.color });
    const style = Buffer.concat([varInt(BAR_COLORS[next.color]), varInt(0)]);
    const last = this.shown;
    this.shown = next;
    if (!last) return [this.packet(0, title, float(next.progress), style, Buffer.from([0]))];
    const changes: Buffer[] = [];
    if (last.progress !== next.progress) changes.push(this.packet(2, float(next.progress)));
    if (last.text !== next.text || last.color !== next.color) changes.push(this.packet(3, title));
    if (last.color !== next.color) changes.push(this.packet(4, style));
    return changes;
  }
}

export function transferPacket(ids: Ids, host: string, port: number): Buffer {
  return packet(ids.transfer, text(host), varInt(port));
}

/** A chat message that asks to open a page when clicked. */
export function linkMessage(protocol: number, ids: Ids, label: string, url: string): Buffer {
  const click: NbtCompound =
    protocol >= NEW_CLICK_EVENTS
      ? { click_event: { action: 'open_url', url } }
      : { clickEvent: { action: 'open_url', value: url } };
  return packet(
    ids.chat,
    networkNbt({ text: label, color: 'green', underlined: true, ...click }),
    Buffer.from([0]) // In the chat, not above the hotbar
  );
}

/** A window with a button that opens a page. Null for versions without such windows. */
export function linkDialog(
  ids: Ids,
  title: string,
  body: string,
  button: string,
  url: string
): Buffer | null {
  if (ids.dialog === undefined) return null;
  const dialog: NbtCompound = {
    type: 'minecraft:confirmation',
    title,
    body: [{ type: 'minecraft:plain_message', contents: body }],
    yes: { label: button, action: { type: 'minecraft:open_url', url } },
    no: { label: 'Back to the lobby' },
  };
  return packet(ids.dialog, varInt(0), networkNbt(dialog));
}

/** Block that a player clicked, from the content of the "use item on" packet. */
export function clickedBlock(content: Buffer): Position | null {
  if (content.length < 9) return null;
  const packed = content.readBigInt64BE(1); // After the hand, which is 0 or 1
  const part = (bits: number, shift: bigint) => Number(BigInt.asIntN(bits, packed >> shift));
  return [part(26, 38n), part(12, 0n), part(26, 12n)];
}
