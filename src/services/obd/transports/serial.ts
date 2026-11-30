import { ObdTransport } from '../transport';

export function serialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/** Web Serial (desktop Chrome / Edge): USB OBD cables and paired Bluetooth Classic adapters. */
export class SerialTransport implements ObdTransport {
  public readonly kind = 'serial' as const;
  public readonly deviceId = 'serial-port';
  public readonly deviceName = 'Serial adapter';
  public onData: (chunk: string) => void = () => {};
  public onClose: (reason?: string) => void = () => {};

  private port: any = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  private writer: WritableStreamDefaultWriter<string> | null = null;
  private readClosed: Promise<void> | null = null;
  private writeClosed: Promise<void> | null = null;
  private userClosed = false;

  public static async open(baudRate: number): Promise<SerialTransport> {
    if (!serialSupported()) {
      throw new Error('Serial ports are only available in desktop Chrome, Edge or Brave.');
    }
    const t = new SerialTransport();
    t.port = await (navigator as any).serial.requestPort();
    await t.port.open({ baudRate });

    const decoder = new TextDecoderStream();
    t.readClosed = t.port.readable.pipeTo(decoder.writable).catch(() => {});
    t.reader = decoder.readable.getReader();

    const encoder = new TextEncoderStream();
    t.writeClosed = encoder.readable.pipeTo(t.port.writable).catch(() => {});
    t.writer = encoder.writable.getWriter();

    void t.readLoop();
    return t;
  }

  private async readLoop() {
    try {
      while (this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) this.onData(value);
      }
    } catch {
      // port unplugged
    }
    if (!this.userClosed) {
      this.userClosed = true;
      this.onClose('Serial port disconnected');
    }
  }

  public async write(data: string): Promise<void> {
    if (!this.writer || this.userClosed) throw new Error('Serial port is closed');
    await this.writer.write(data);
  }

  public async close(): Promise<void> {
    this.userClosed = true;
    try { await this.reader?.cancel(); } catch { /* ignore */ }
    try { await this.readClosed; } catch { /* ignore */ }
    try { await this.writer?.close(); } catch { /* ignore */ }
    try { await this.writeClosed; } catch { /* ignore */ }
    try { await this.port?.close(); } catch { /* ignore */ }
    this.reader = null;
    this.writer = null;
    this.port = null;
  }
}
