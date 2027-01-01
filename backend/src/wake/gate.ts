import net from 'node:net';
import { PacketReader, packet, splitPackets, text } from './protocol.js';

const IDLE_MS = 15_000;
const MAX_CONNECTIONS = 64;
const STATUS = 1;
const LOGIN = 2;
const TRANSFERRED = 3;

export interface GateHandlers {
  /** Text under the name of the server in the server list. */
  motd: () => string;
  maxPlayers: () => number;
  versionName: () => string;
  /** Somebody wants to play. Returns what to tell them. */
  onJoin: (player: string) => string;
  onError: (err: NodeJS.ErrnoException) => void;
}

/** Answers on the port of a stopped server: shows it in the server list and reports joins. */
export function openGate(port: number, handlers: GateHandlers): net.Server {
  const gate = net.createServer((socket) => serve(socket, handlers));
  gate.maxConnections = MAX_CONNECTIONS;
  gate.on('error', handlers.onError);
  gate.listen(port, '0.0.0.0');
  return gate;
}

function serve(socket: net.Socket, handlers: GateHandlers): void {
  let buffered: Buffer = Buffer.alloc(0);
  let state = 0;
  let protocol = 0;
  socket.setTimeout(IDLE_MS, () => socket.destroy());
  socket.on('error', () => socket.destroy());
  socket.on('data', (chunk) => {
    try {
      const { packets, rest } = splitPackets(Buffer.concat([buffered, chunk]));
      buffered = rest;
      for (const data of packets) handle(new PacketReader(data));
    } catch {
      socket.destroy(); // Not a Minecraft client, or one from before 1.7
    }
  });

  const handle = (data: PacketReader) => {
    const id = data.varInt();
    if (state === 0 && id === 0) {
      protocol = data.varInt();
      data.string(1024); // The address; mod loaders add their own marks to it
      data.uint16();
      state = data.varInt();
      if (![STATUS, LOGIN, TRANSFERRED].includes(state)) socket.destroy();
    } else if (state === STATUS && id === 0) {
      const status = {
        version: { name: handlers.versionName(), protocol },
        players: { max: handlers.maxPlayers(), online: 0 },
        description: { text: handlers.motd() },
      };
      socket.write(packet(0, text(JSON.stringify(status))));
    } else if (state === STATUS && id === 1) {
      socket.end(packet(1, data.rest()));
    } else if ((state === LOGIN || state === TRANSFERRED) && id === 0) {
      state = -1; // One answer per connection
      const player = data.string(64);
      if (!/^\w{1,16}$/.test(player)) throw new Error('Invalid name');
      socket.end(packet(0, text(JSON.stringify({ text: handlers.onJoin(player) }))));
    } else {
      socket.destroy();
    }
  };
}
