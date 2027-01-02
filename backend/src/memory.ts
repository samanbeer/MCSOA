/** How much memory servers may use without starving the system they run on. */

export type DeviceKind = 'phone' | 'desktop' | 'server';

export interface Device {
  kind: DeviceKind;
  totalMb: number;
  /** Currently free, or null where the system cannot tell reliably. */
  freeMb: number | null;
}

const STEP_MB = 256;
const MAX_HEAP_MB = 16_384; // More only makes garbage collection pauses longer
// Java needs more than the heap: compiled code, threads, network buffers and the collector itself
const JAVA_FIXED_MB = 500;
const JAVA_SHARE = 1.1;

const roundDown = (mb: number) => Math.floor(mb / STEP_MB) * STEP_MB;

function systemReserveMb({ kind, totalMb }: Device): number {
  switch (kind) {
    case 'phone': // Android kills or swaps what does not fit, which freezes the server
      return Math.max(1800, totalMb * 0.3);
    case 'desktop':
      return Math.min(8192, Math.max(3072, totalMb * 0.25));
    case 'server':
      return Math.max(768, totalMb * 0.2);
  }
}

/** Old phones: enough for a few players, but creating new terrain takes them seconds per chunk. */
export function isWeakPhone({ kind, totalMb }: Device): boolean {
  return kind === 'phone' && totalMb < 3000;
}

/** Largest heap that is safe for this device when nothing else needs memory. */
export function maxHeapMb(device: Device): number {
  const usable = device.totalMb - systemReserveMb(device) - JAVA_FIXED_MB;
  return Math.max(512, Math.min(MAX_HEAP_MB, roundDown(usable / JAVA_SHARE)));
}

/** Too little is left for Paper, such as on a phone with 4 GB or a small rented server with 2 GB. */
export function isLowOnMemory(device: Device): boolean {
  return maxHeapMb(device) < 1536;
}

/**
 * Heap for a server that is about to start.
 * @param wantedMb set by the user, or null for as much as possible
 * @param othersMb heaps of the servers that are already running
 */
export function heapForStart(device: Device, wantedMb: number | null, othersMb: number[]): number {
  let limit = maxHeapMb(device);
  for (const heap of othersMb) limit -= heap + JAVA_FIXED_MB / JAVA_SHARE;
  if (device.kind === 'desktop' && device.freeMb !== null) {
    // Games and browsers already hold part of the memory; leave them that and a little more
    limit = Math.min(limit, Math.max(2048, (device.freeMb - 1024 - JAVA_FIXED_MB) / JAVA_SHARE));
  }
  const smallest = Math.min(1024, maxHeapMb(device));
  return Math.min(wantedMb ?? Infinity, Math.max(smallest, roundDown(limit)));
}
