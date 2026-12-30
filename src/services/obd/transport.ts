/**
 * A byte pipe to an ELM327-compatible adapter. BLE, Web Serial and the built-in demo adapter all
 * implement this so the OBD logic above it is written (and tested) once.
 */
export interface ObdTransport {
  readonly kind: 'ble' | 'serial' | 'demo';
  readonly deviceId: string;
  readonly deviceName: string;

  /** Set by the owner after construction; the transport calls them. */
  onData: (chunk: string) => void;
  onClose: (reason?: string) => void;

  /** Writes text (commands end with \r). Implementations split to the link's packet size. */
  write(data: string): Promise<void>;
  /** Releases the link. Must not call onClose (the caller already knows). */
  close(): Promise<void>;
}

export interface LogEntry {
  timestamp: string;
  direction: 'tx' | 'rx' | 'system';
  message: string;
  description?: string;
}

/** The message of a connection that failed because the phone's Bluetooth is off. */
export const BLUETOOTH_OFF = 'Bluetooth is off. Turn it on to connect.';

export const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export const clock = () => new Date().toLocaleTimeString();
