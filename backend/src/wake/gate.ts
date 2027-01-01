import net from 'node:net';
import { PacketReader, packet, splitPackets, text } from './protocol.js';

const IDLE_MS = 15_000;
const MAX_CONNECTIONS = 64;
const STATUS = 1;
const LOGIN = 2;
const TRANSFERRED = 3;

export interface Visitor {
  player: string;
  protocol: number;
  /** Address the player typed in, without the marks of mod loaders. */
  host: string;
  port: number;
}

/** A text ends the connection with a message. A function takes it over, with what was received. */
export type JoinAnswer = string | ((socket: net.Socket, received: Buffer) => void);

export interface GateHandlers {
  /** Text under the name of the server in the server list. */
  motd: () => string;
  maxPlayers: () => number;
  versionName: () => string;
  /** Somebody wants to play. */
  onJoin: (visitor: Visitor) => JoinAnswer;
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

export function loginRefusal(message: string): Buffer {
  return packet(0, text(JSON.stringify({ text: message })));
}

function serve(socket: net.Socket, handlers: GateHandlers): void {
  let received: Buffer = Buffer.alloc(0);
  let buffered: Buffer = Buffer.alloc(0);
  let state = 0;
  let protocol = 0;
  let host = '';
  let port = 0;
  socket.setTimeout(IDLE_MS, () => socket.destroy());
  socket.on('error', () => socket.destroy());
  const onData = (chunk: Buffer) => {
    try {
      received = Buffer.concat([received, chunk]);
      const { packets, rest } = splitPackets(Buffer.concat([buffered, chunk]));
      buffered = rest;
      for (const data of packets) handle(new PacketReader(data));
    } catch {
      socket.destroy(); // Not a Minecraft client, or one from before 1.7
    }
  };
  socket.on('data', onData);

  const handle = (data: PacketReader) => {
    const id = data.varInt();
    if (state === 0 && id === 0) {
      protocol = data.varInt();
      host = data.string(1024).split('\0')[0].replace(/\.$/, '');
      port = data.uint16();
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
      const answer = handlers.onJoin({ player, protocol, host, port });
      if (typeof answer === 'string') {
        socket.end(loginRefusal(answer));
      } else {
        socket.off('data', onData);
        socket.setTimeout(0);
        socket.pause();
        answer(socket, received);
      }
    } else {
      socket.destroy();
    }
  };
}
