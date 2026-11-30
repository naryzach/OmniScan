import { describe, it, expect } from 'vitest';
import {
  toMessages, extractDtcCodes, parseVinResponse, parseSupportedPids, parseReadinessMonitors,
  decodeLivePid, parseMode06Results, parseMode06SupportMask, splitLines,
} from '../parse';
import { classifyReply } from '../elm';

const L = (s: string) => splitLines(s);

describe('toMessages', () => {
  it('reads single frames, unspaced hex and ignores status text', () => {
    expect(toMessages(['SEARCHING...', '41 0C 1A F8'])).toEqual([[0x41, 0x0c, 0x1a, 0xf8]]);
    expect(toMessages(['410C1AF8'])).toEqual([[0x41, 0x0c, 0x1a, 0xf8]]);
    expect(toMessages(['NO DATA'])).toEqual([]);
  });

  it('assembles ISO-TP multi frame replies using the length line', () => {
    const msgs = toMessages(['00B', '0: 43 04 01 71 04 20', '1: 01 33 05 55 00 00 00']);
    expect(msgs).toEqual([[0x43, 0x04, 0x01, 0x71, 0x04, 0x20, 0x01, 0x33, 0x05, 0x55, 0x00]]);
  });
});

describe('trouble codes', () => {
  it('CAN: skips the count byte (the old parser shifted every code by one byte)', () => {
    // two codes: P0171, P0420
    expect(extractDtcCodes(L('43 02 01 71 04 20'), 0x43)).toEqual(['P0171', 'P0420']);
  });

  it('CAN: trusts the count byte even when the ECU pads the frame', () => {
    expect(extractDtcCodes(L('43 02 01 71 04 20 00 00'), 0x43, true)).toEqual(['P0171', 'P0420']);
  });

  it('CAN: no codes stored', () => {
    expect(extractDtcCodes(L('43 00'), 0x43)).toEqual([]);
  });

  it('CAN: multi frame reply with four codes', () => {
    const lines = L('00A\r0: 43 04 01 71 04 20\r1: 03 01 03 02 00 00 00');
    expect(extractDtcCodes(lines, 0x43)).toEqual(['P0171', 'P0420', 'P0301', 'P0302']);
  });

  it('legacy protocols: no count byte and one line per ECU message, padded', () => {
    const lines = L('43 01 71 04 20 00 00\r43 03 01 00 00 00 00');
    expect(extractDtcCodes(lines, 0x43)).toEqual(['P0171', 'P0420', 'P0301']);
  });

  it('legacy: nothing stored', () => {
    expect(extractDtcCodes(L('43 00 00 00 00 00 00'), 0x43)).toEqual([]);
  });

  it('decodes the code letter from the top two bits', () => {
    expect(extractDtcCodes(L('43 04 C1 00 41 23 81 01 01 22'), 0x43, true)).toEqual(['U0100', 'C0123', 'B0101', 'P0122']);
  });

  it('pending (47) and permanent (4A) services are handled the same way', () => {
    expect(extractDtcCodes(L('47 01 03 00'), 0x47)).toEqual(['P0300']);
    expect(extractDtcCodes(L('4A 01 04 20'), 0x4a)).toEqual(['P0420']);
  });

  it('ignores replies of other services', () => {
    expect(extractDtcCodes(L('41 0C 1A F8'), 0x43)).toEqual([]);
  });
});

describe('VIN', () => {
  const vin = '1FTFW1E85JFC19284';
  const bytes = [...vin].map(c => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

  it('CAN multi frame', () => {
    const lines = ['014', `0: 49 02 01 ${bytes.slice(0, 3).join(' ')}`, `1: ${bytes.slice(3, 10).join(' ')}`, `2: ${bytes.slice(10).join(' ')}`];
    expect(parseVinResponse(lines)).toBe(vin);
  });

  it('legacy protocols: numbered lines padded with zeros', () => {
    const padded = ['00', '00', '00', ...bytes];
    const lines: string[] = [];
    for (let i = 0; i < padded.length; i += 4) lines.push(`49 02 0${lines.length + 1} ${padded.slice(i, i + 4).join(' ')}`);
    expect(parseVinResponse(lines)).toBe(vin);
  });

  it('returns null when the ECU has none', () => {
    expect(parseVinResponse(['NO DATA'])).toBeNull();
  });
});

describe('PID decoding', () => {
  it('decodes values and rejects too-short data', () => {
    expect(decodeLivePid('010C', ['41 0C 1A F8'])).toBe(1726);
    expect(decodeLivePid('010C', ['41 0C 1A'])).toBeNull(); // RPM needs two bytes
    expect(decodeLivePid('0105', ['41 05 7B'])).toBe(Math.round(((0x7b - 40) * 9) / 5 + 32));
  });

  it('keeps data that follows BUS INIT: OK (ISO 9141 / KWP) instead of treating it as a failure', () => {
    const r = classifyReply('010C', 'SEARCHING...\rBUS INIT: OK\r41 0C 1A F8 \r\r', 10);
    expect(r.flags.has('busInitOk')).toBe(true);
    expect(r.busFailure).toBe(false);
    expect(decodeLivePid('010C', r.lines)).toBe(1726);
  });

  it('a reply for a different PID is not accepted', () => {
    expect(decodeLivePid('010C', ['41 0D 20'])).toBeNull();
  });

  it('battery voltage', () => {
    expect(decodeLivePid('ATRV', ['12.6V'])).toBe(12.6);
  });
});

describe('adapter replies', () => {
  it('strips the echo and flags failures', () => {
    const r = classifyReply('010C', '010C\rNO DATA\r\r', 5);
    expect(r.lines).toEqual(['NO DATA']);
    expect(r.busFailure).toBe(true);
    expect(r.hasData).toBe(false);
  });

  it('UNABLE TO CONNECT and STOPPED are failures', () => {
    expect(classifyReply('0100', 'SEARCHING...\rUNABLE TO CONNECT\r', 5).busFailure).toBe(true);
    expect(classifyReply('0100', 'STOPPED\r', 5).busFailure).toBe(true);
  });

  it('AT replies', () => {
    expect(classifyReply('ATE0', 'ATE0\rOK\r', 5).isOk).toBe(true);
  });
});

describe('supported PIDs / readiness / Mode 06', () => {
  it('reads the bitmap', () => {
    const set = parseSupportedPids(L('41 00 BE 3F A8 13'), 0x00);
    expect(set.has('0101')).toBe(true);
    expect(set.has('010C')).toBe(true);
    expect(set.has('010D')).toBe(true);
    expect(set.has('0120')).toBe(true); // bit 32: next block exists
  });

  it('reads readiness with MIL, count and monitor state', () => {
    const r = parseReadinessMonitors(L('41 01 82 07 E5 05')); // MIL on, 2 codes
    expect(r.milActive).toBe(true);
    expect(r.dtcCount).toBe(2);
    expect(r.monitors.find(m => m.id === 'catalyst')?.status).toBe('not_ready');
    expect(r.monitors.find(m => m.id === 'misfire')?.status).toBe('ready');
    expect(r.monitors.find(m => m.id === 'egr')?.status).toBe('ready');
  });

  it('reads Mode 06 records', () => {
    const items = parseMode06Results(L('00A\r0: 46 21 01 01 00 26\r1: 00 00 00 60 00 00 00'));
    expect(items).toHaveLength(1);
    expect(items[0].currentValue).toBe(38);
    expect(items[0].maxLimit).toBe(96);
    expect(items[0].status).toBe('pass');
    expect(parseMode06SupportMask(L('46 20 80 00 00 00'), 0x20)).toEqual([0x21]);
  });
});
