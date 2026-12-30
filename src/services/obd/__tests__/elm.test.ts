import { describe, it, expect, vi } from 'vitest';
import { ElmClient } from '../elm';
import { ObdTransport, sleep } from '../transport';

const SCALE = 0.04;

/** A link whose behavior each test writes itself. */
function link(write: (data: string, emit: (text: string) => void) => Promise<void>): ObdTransport {
  const t: ObdTransport = {
    kind: 'ble', deviceId: 'x', deviceName: 'x',
    onData: () => {}, onClose: () => {},
    write: data => write(data, text => t.onData(text)),
    close: async () => {},
  };
  return t;
}

describe('ElmClient on a bad link', () => {
  it('reports a dead link when every write fails', async () => {
    const elm = new ElmClient(link(async () => { throw new Error('Bluetooth link is closed'); }), SCALE);
    let stalled = 0;
    elm.onStall = () => { stalled++; };
    for (let i = 0; i < 6; i++) await expect(elm.exec('ATRV')).rejects.toThrow(/Write failed/);
    expect(stalled).toBe(1);
  });

  it('never takes a late reply for the answer to the next command', async () => {
    vi.useFakeTimers();
    try {
      let last = '';
      const elm = new ElmClient(link(async (data, emit) => {
        const cmd = data.trim();
        if (cmd === '010C') { // answers just as the client gives up waiting and sends its interrupt
          last = '41 0C 0F A0';
          setTimeout(() => emit(`${last}\r\r>`), 1950);
        } else if (cmd === '') { // a bare CR makes an idle ELM327 repeat its last command
          await sleep(100); // the radio takes a moment
          setTimeout(() => emit(`${last}\r\r>`), 60);
        } else {
          setTimeout(() => emit('41 05 7B\r\r>'), 100);
        }
      }));

      const first = elm.exec('010C', { timeoutMs: 1000 }).catch(() => null);
      const second = elm.exec('0105', { timeoutMs: 2000 });
      await vi.advanceTimersByTimeAsync(6000);
      await first;
      expect((await second).raw).toBe('41 05 7B');
    } finally {
      vi.useRealTimers();
    }
  });
});
