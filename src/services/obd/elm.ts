import { ObdTransport, LogEntry, clock } from './transport';
import { splitLines } from './parse';

export type ElmFlag =
  | 'noData' | 'unable' | 'canError' | 'busError' | 'busBusy' | 'busInitOk' | 'busInitError'
  | 'stopped' | 'searching' | 'bufferFull' | 'dataError' | 'unknownCmd' | 'fbError' | 'lvReset' | 'actAlert';

const FLAG_PATTERNS: [RegExp, ElmFlag][] = [
  [/NO DATA/, 'noData'],
  [/UNABLE TO CONNECT/, 'unable'],
  [/CAN ERROR/, 'canError'],
  [/BUS ERROR/, 'busError'],
  [/BUS BUSY/, 'busBusy'],
  [/BUS\s*INIT:?\s*\.*\s*OK/, 'busInitOk'],
  [/BUS\s*INIT:?\s*\.*\s*ERR/, 'busInitError'],
  [/STOPPED/, 'stopped'],
  [/SEARCHING/, 'searching'],
  [/BUFFER FULL/, 'bufferFull'],
  [/DATA ERROR/, 'dataError'],
  [/FB ERROR/, 'fbError'],
  [/LV RESET/, 'lvReset'],
  [/ACT ALERT/, 'actAlert'],
];

export interface ElmReply {
  cmd: string;
  /** Reply text with the command echo removed. */
  raw: string;
  /** Non-empty lines of the reply. */
  lines: string[];
  flags: Set<ElmFlag>;
  /** At least one line of hex data and no failure message. */
  hasData: boolean;
  /** An AT command answered OK. */
  isOk: boolean;
  /** The ECU is not answering (no data, unable to connect, bus error ...). */
  busFailure: boolean;
  ms: number;
}

export class ElmError extends Error {
  constructor(public readonly kind: 'timeout' | 'closed' | 'write', message: string) {
    super(message);
  }
}

export interface ExecOptions {
  timeoutMs?: number;
  /** Higher runs first. Polling is 0, user and diagnostic requests are higher. */
  priority?: number;
  /** Write tx/rx lines to the log (off for high-rate polling). */
  log?: boolean;
}

interface Task {
  cmd: string;
  timeoutMs: number;
  priority: number;
  log: boolean;
  resolve: (r: ElmReply) => void;
  reject: (e: unknown) => void;
}

const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();

export function classifyReply(cmd: string, rawText: string, ms: number): ElmReply {
  let lines = splitLines(rawText);
  // Drop echo of the command (adapter has ATE1 until we switch it off)
  if (lines.length > 0 && norm(lines[0]) === norm(cmd)) lines = lines.slice(1);

  const flags = new Set<ElmFlag>();
  const upperLines = lines.map(l => l.toUpperCase());
  for (const line of upperLines) {
    for (const [re, flag] of FLAG_PATTERNS) if (re.test(line)) flags.add(flag);
    if (line === '?') flags.add('unknownCmd');
  }

  const isHexLine = (l: string) => /^([0-9A-F]{2}\s*)+$/.test(l) || /^[0-9A-F]:\s*([0-9A-F]{2}\s*)+$/.test(l) || /^[0-9A-F]{3}$/.test(l);
  const hasHex = upperLines.some(isHexLine);
  const busFailure = flags.has('noData') || flags.has('unable') || flags.has('canError') || flags.has('busError')
    || flags.has('busInitError') || flags.has('stopped') || flags.has('fbError') || flags.has('busBusy');

  return {
    cmd,
    raw: lines.join('\n'),
    lines,
    flags,
    hasData: hasHex && !busFailure,
    isOk: upperLines.includes('OK'),
    busFailure,
    ms,
  };
}

/**
 * Serializes commands to an ELM327 and returns one complete reply per command.
 *
 * What makes this more robust than "write, wait for '>'":
 *  - After a timeout the late reply is waited out (or the adapter is interrupted with a CR) before
 *    the next command goes out, so an old answer can never be taken for the next command's answer.
 *  - Bytes that arrive while no command is pending are discarded.
 *  - A closed link rejects everything that is queued instead of leaving callers hanging.
 */
export class ElmClient {
  private buffer = '';
  private current: Task | null = null;
  private currentStart = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Task[] = [];
  private pumping = false;
  private closed = false;
  private promptWaiter: (() => void) | null = null;
  private consecutiveFailures = 0;

  /** Called when several commands in a row could not be sent or got no reply at all: the link is probably dead. */
  public onStall: (() => void) | null = null;
  public onLog: ((entry: LogEntry) => void) | null = null;
  public lastRxAt = 0;

  constructor(private transport: ObdTransport, private scale = 1) {
    transport.onData = chunk => this.onChunk(chunk);
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public exec(cmd: string, opts: ExecOptions = {}): Promise<ElmReply> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new ElmError('closed', 'Adapter link is closed'));
        return;
      }
      const task: Task = {
        cmd: cmd.trim(),
        timeoutMs: opts.timeoutMs ?? 3000,
        priority: opts.priority ?? 0,
        log: opts.log ?? (opts.priority ?? 0) > 0,
        resolve,
        reject,
      };
      // keep queue ordered by priority, FIFO within a priority
      let i = this.queue.length;
      while (i > 0 && this.queue[i - 1].priority < task.priority) i--;
      this.queue.splice(i, 0, task);
      void this.pump();
    });
  }

  /** Plain-string variant for callers that only need the text. */
  public async sendCommand(cmd: string, timeoutMs = 3000): Promise<string> {
    return (await this.exec(cmd, { timeoutMs, priority: 5 })).raw;
  }

  public close(reason = 'Adapter link closed') {
    if (this.closed) return;
    this.closed = true;
    this.clearTimer();
    const err = new ElmError('closed', reason);
    if (this.current) {
      const t = this.current;
      this.current = null;
      t.reject(err);
    }
    for (const t of this.queue.splice(0)) t.reject(err);
    this.promptWaiter?.();
  }

  // ---------------------------------------------------------------------------------------

  private onChunk(chunk: string) {
    if (this.closed) return;
    this.lastRxAt = Date.now();
    this.buffer += chunk.replace(/\0/g, '');
    const idx = this.buffer.indexOf('>');
    if (idx < 0) return;

    const text = this.buffer.slice(0, idx);
    this.buffer = '';
    this.consecutiveFailures = 0;

    if (this.promptWaiter) {
      this.promptWaiter();
      return;
    }
    const task = this.current;
    if (!task) return; // stray data while idle: ignore
    this.clearTimer();
    this.current = null;
    const reply = classifyReply(task.cmd, text, Date.now() - this.currentStart);
    if (task.log) this.log('rx', reply.raw || '(empty)');
    task.resolve(reply);
  }

  private async pump() {
    if (this.pumping || this.closed) return;
    this.pumping = true;
    try {
      while (!this.closed && this.queue.length > 0) {
        const task = this.queue.shift()!;
        await this.run(task);
      }
    } finally {
      this.pumping = false;
    }
  }

  private run(task: Task): Promise<void> {
    return new Promise<void>(done => {
      const originalResolve = task.resolve;
      const originalReject = task.reject;
      task.resolve = r => { originalResolve(r); done(); };
      task.reject = e => { originalReject(e); done(); };

      this.current = task;
      this.currentStart = Date.now();
      this.buffer = '';
      if (task.log) this.log('tx', task.cmd);

      this.timer = setTimeout(() => void this.onTimeout(task), task.timeoutMs);

      this.transport.write(task.cmd + '\r').catch(err => {
        if (this.current !== task) return;
        this.clearTimer();
        this.current = null;
        task.reject(new ElmError('write', `Write failed: ${err?.message || err}`));
        this.noteFailure();
      });
    });
  }

  private async onTimeout(task: Task) {
    if (this.current !== task) return;
    this.timer = null;
    if (task.log) this.log('system', `No reply to ${task.cmd} after ${task.timeoutMs} ms`);
    await this.recover();
    if (this.current === task) {
      this.current = null;
      task.reject(new ElmError('timeout', `No reply to ${task.cmd} within ${task.timeoutMs} ms`));
    }
    this.noteFailure();
  }

  private noteFailure() {
    if (this.closed || ++this.consecutiveFailures < 5) return;
    this.consecutiveFailures = 0;
    this.onStall?.();
  }

  /** Make sure a late reply can not be mistaken for the answer to the next command. */
  private async recover() {
    if (this.closed) return;
    if (await this.waitForPrompt(this.ms(900))) return;
    // Still busy (searching / initializing): any character interrupts the adapter.
    // A reply that turns up while the CR is on its way is dropped here too: the adapter was idle after all, so the
    // CR makes it repeat its last command, and that second reply must be waited out below.
    this.promptWaiter = () => { this.buffer = ''; };
    try {
      await this.transport.write('\r');
    } catch {
      this.promptWaiter = null;
      return;
    }
    await this.waitForPrompt(this.ms(1500));
  }

  private ms(n: number) {
    return Math.max(5, Math.round(n * this.scale));
  }

  private waitForPrompt(ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.promptWaiter = null;
        resolve(false);
      }, ms);
      this.promptWaiter = () => {
        clearTimeout(timer);
        this.promptWaiter = null;
        this.buffer = '';
        resolve(true);
      };
    });
  }

  private clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private log(direction: LogEntry['direction'], message: string) {
    this.onLog?.({ timestamp: clock(), direction, message });
  }
}
