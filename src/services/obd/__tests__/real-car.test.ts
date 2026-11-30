import { describe, it, expect } from 'vitest';
import { classifyReply } from '../elm';
import {
  parseVinResponse, parseDTCResponse, parseReadinessMonitors, parseSupportedPids, decodeLivePid,
  parseMode06SupportMask, parseMode06Legacy,
} from '../parse';

/**
 * Replies captured from a real 2004 Honda Civic (ISO 9141-2) through a FIXD sensor (ELM327 v1.5),
 * on 2026-11-09. They are the cases the first version of the parser got wrong.
 */
const r = (cmd: string, text: string) => classifyReply(cmd, text, 10);

describe('real 2004 Honda Civic over ISO 9141-2', () => {
  it('protocol search reply: SEARCHING... then data', () => {
    const reply = r('0100', 'SEARCHING...\r41 00 BE 3E A8 11 \r\r');
    expect(reply.hasData).toBe(true);
    expect(reply.busFailure).toBe(false);
    const pids = parseSupportedPids(reply.lines, 0x00);
    expect(pids.has('010C')).toBe(true);
    expect(pids.has('0105')).toBe(true);
    expect(pids.has('0120')).toBe(true); // last bit set: the next block of PIDs exists
  });

  it('VIN spread over five numbered lines', () => {
    const reply = r('0902', '49 02 01 00 00 00 32 \r49 02 02 48 47 45 53 \r49 02 03 31 35 35 32 \r49 02 04 34 48 31 32 \r49 02 05 33 34 35 36 \r\r');
    expect(parseVinResponse(reply.lines)).toBe('2HGES15524H123456');
  });

  it('stored codes: NO DATA means none; pending code P0303', () => {
    expect(r('03', 'NO DATA\r\r').flags.has('noData')).toBe(true);
    expect(parseDTCResponse(r('07', '47 03 03 00 00 00 00 \r\r').lines, 'pending').map(d => d.code)).toEqual(['P0303']);
  });

  it('readiness: MIL off, EVAP and O2 incomplete', () => {
    const ready = parseReadinessMonitors(r('0101', '41 01 00 07 E5 24 \r\r').lines);
    expect(ready.milActive).toBe(false);
    expect(ready.dtcCount).toBe(0);
    const state = (id: string) => ready.monitors.find(m => m.id === id)?.status;
    expect(state('catalyst')).toBe('ready');
    expect(state('evap')).toBe('not_ready');
    expect(state('o2')).toBe('not_ready');
    expect(state('o2_heater')).toBe('ready');
    expect(state('egr')).toBe('ready');
  });

  it('live PID reply is decoded', () => {
    expect(decodeLivePid('010C', ['41 0C 1F 88'])).toBe(2018);
  });

  it('Mode 06 on this protocol uses the short 5 byte format', () => {
    expect(parseMode06SupportMask(['46 00 FF 88 00 01 81'], 0x00)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 32]);
    const items = parseMode06Legacy(['46 05 81 03 92 03 73']);
    expect(items).toHaveLength(1);
    expect(items[0].currentValue).toBe(0x392);
    expect(items[0].maxLimit).toBe(0x373);
    expect(items[0].status).toBe('in_progress'); // shown raw, not judged
  });
});
