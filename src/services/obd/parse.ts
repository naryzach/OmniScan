import { DTC, ReadinessMonitor, FreezeFrameData, Mode06Item } from '../../types/obd';
import { getDtcInfo } from '../../data/dtcDatabase';
import { PID_DEFINITIONS } from './pidDefinitions';

/**
 * Turns the text an ELM327 returns into logical OBD messages (one byte array per ECU response).
 *
 * Handles:
 *  - single frames           "41 0C 1A F8"
 *  - unspaced hex            "410C1AF8"
 *  - ISO-TP multi frames     "014" / "0: 49 02 01 31 46 54" / "1: ..." (CAN with headers off)
 *  - several ECUs answering  one line (or group) each
 *  - status text lines       "SEARCHING...", "BUS INIT: OK", "NO DATA" (ignored)
 */
export function toMessages(lines: string[]): number[][] {
  const messages: number[][] = [];
  let group: { expected: number; bytes: number[] } | null = null;

  const flushGroup = () => {
    if (group && group.bytes.length > 0) {
      messages.push(group.expected > 0 ? group.bytes.slice(0, group.expected) : group.bytes);
    }
    group = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim().toUpperCase();
    if (!line) continue;

    // ISO-TP length header: exactly 3 hex digits, no spaces ("014")
    if (/^[0-9A-F]{3}$/.test(line)) {
      flushGroup();
      group = { expected: parseInt(line, 16), bytes: [] };
      continue;
    }

    // ISO-TP segment: "0: 49 02 01 ..." / "1: ..."
    const seg = line.match(/^[0-9A-F]:\s*(.*)$/);
    if (seg) {
      if (!group) group = { expected: 0, bytes: [] };
      group.bytes.push(...hexBytes(seg[1]));
      continue;
    }

    flushGroup();
    const bytes = hexBytes(line);
    // Skip lines that are not pure hex (status messages): they would leave stray tokens out anyway.
    if (bytes.length > 0 && /^[0-9A-F\s]+$/.test(line)) {
      messages.push(bytes);
    }
  }
  flushGroup();
  return messages;
}

function hexBytes(text: string): number[] {
  const out: number[] = [];
  for (const token of text.trim().split(/\s+/)) {
    if (!token) continue;
    if (!/^[0-9A-F]+$/.test(token)) continue;
    if (token.length === 2) {
      out.push(parseInt(token, 16));
    } else if (token.length % 2 === 0) {
      for (let i = 0; i < token.length; i += 2) out.push(parseInt(token.slice(i, i + 2), 16));
    }
  }
  return out;
}

/** Back-compat: flatten every hex byte in a raw reply. */
export function cleanHexResponse(raw: string): number[] {
  return toMessages(splitLines(raw)).flat();
}

export function splitLines(raw: string): string[] {
  return (raw || '').replace(/>/g, '').split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
}

/** Finds the first message that starts with the given prefix and returns the bytes after it. */
export function findResponse(messages: number[][], prefix: number[]): number[] | null {
  for (const m of messages) {
    let match = m.length >= prefix.length;
    for (let i = 0; match && i < prefix.length; i++) if (m[i] !== prefix[i]) match = false;
    if (match) return m.slice(prefix.length);
  }
  return null;
}

/** Negative response ("7F <service> <code>") for the given service, if present. */
export function findNegativeResponse(messages: number[][], service: number): number | null {
  for (const m of messages) {
    if (m.length >= 3 && m[0] === 0x7f && m[1] === service) return m[2];
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Mode 01 PID decoding
// ---------------------------------------------------------------------------------------------

/** Decodes a Mode 01 PID reply (e.g. cmd "010C") to a number, or null if the reply has no data. */
export function decodeLivePid(cmd: string, lines: string[]): number | null {
  const clean = cmd.trim().toUpperCase();
  if (clean === 'ATRV') {
    const m = lines.join(' ').toUpperCase().match(/(\d+(?:\.\d+)?)\s*V?/);
    return m ? parseFloat(m[1]) : null;
  }
  if (!clean.startsWith('01') || clean.length < 4) return null;
  const pidByte = parseInt(clean.slice(2, 4), 16);
  const data = findResponse(toMessages(lines), [0x41, pidByte]);
  if (!data || data.length === 0) return null;
  const def = PID_DEFINITIONS[clean.slice(0, 4)];
  if (!def) return null;
  if (data.length < def.bytes) return null;
  const val = def.decode(data);
  return typeof val === 'number' ? val : parseFloat(val as string);
}

/** Back-compat wrapper used by older callers. */
export function parseLivePidResponse(cmd: string, raw: string): number | null {
  return decodeLivePid(cmd, splitLines(raw));
}

// ---------------------------------------------------------------------------------------------
// Supported PIDs (0100 / 0120 / 0140 / 0160 ...)
// ---------------------------------------------------------------------------------------------

export function parseSupportedPids(lines: string[] | string, base: number): Set<string> {
  const arr = Array.isArray(lines) ? lines : splitLines(lines);
  const supported = new Set<string>();
  for (const m of toMessages(arr)) {
    if (m[0] !== 0x41 || m[1] !== base || m.length < 6) continue;
    for (let byteIdx = 0; byteIdx < 4; byteIdx++) {
      const b = m[2 + byteIdx];
      for (let bit = 0; bit < 8; bit++) {
        if ((b >> (7 - bit)) & 1) {
          const pidNum = base + byteIdx * 8 + bit + 1;
          supported.add(`01${pidNum.toString(16).toUpperCase().padStart(2, '0')}`);
        }
      }
    }
  }
  return supported;
}

// ---------------------------------------------------------------------------------------------
// Trouble codes (Modes 03 / 07 / 0A)
// ---------------------------------------------------------------------------------------------

export function formatDtc(b1: number, b2: number): string {
  const prefix = ['P', 'C', 'B', 'U'][(b1 >> 6) & 0x03];
  const d1 = (b1 >> 4) & 0x03;
  const d2 = b1 & 0x0f;
  const d3 = (b2 >> 4) & 0x0f;
  const d4 = b2 & 0x0f;
  return `${prefix}${d1.toString(16)}${d2.toString(16)}${d3.toString(16)}${d4.toString(16)}`.toUpperCase();
}

/**
 * Extracts DTC strings from the reply to Mode 03 / 07 / 0A.
 *
 * CAN (ISO 15765-4) replies carry a "number of codes" byte after the service byte
 * ("43 02 01 71 04 20"), the older protocols (J1850, ISO 9141, KWP2000) do not
 * ("43 01 71 04 20 00 00", sent as several lines padded with 00 00). Treating both the same way
 * shifts every code by one byte on CAN cars, which is the commonest vehicle type.
 */
export function extractDtcCodes(lines: string[], service: 0x43 | 0x47 | 0x4a, isCanHint?: boolean): string[] {
  const codes: string[] = [];
  for (const msg of toMessages(lines)) {
    if (msg[0] !== service) continue;
    const payload = msg.slice(1);
    let pairs: number[];
    let hasCount: boolean;
    if (isCanHint === true) hasCount = payload.length >= 1 && payload[0] * 2 + 1 <= payload.length;
    else if (isCanHint === false) hasCount = false;
    else hasCount = payload.length % 2 === 1; // unknown bus: an odd number of bytes means a count byte is present
    if (hasCount) {
      const count = payload[0];
      pairs = payload.slice(1, 1 + count * 2);
    } else {
      pairs = payload;
    }
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      if (pairs[i] === 0 && pairs[i + 1] === 0) continue; // padding
      const code = formatDtc(pairs[i], pairs[i + 1]);
      if (!codes.includes(code)) codes.push(code);
    }
  }
  return codes;
}

export function parseDTCResponse(raw: string | string[], type: 'confirmed' | 'pending' | 'permanent', isCanHint?: boolean): DTC[] {
  const lines = Array.isArray(raw) ? raw : splitLines(raw);
  const service = type === 'confirmed' ? 0x43 : type === 'pending' ? 0x47 : 0x4a;
  return extractDtcCodes(lines, service, isCanHint).map(code => {
    const details = getDtcInfo(code);
    return { code, type, description: details.title, severity: details.severity, details };
  });
}

// ---------------------------------------------------------------------------------------------
// Readiness (PID 01)
// ---------------------------------------------------------------------------------------------

export interface ReadinessResult {
  milActive: boolean;
  dtcCount: number;
  isDiesel: boolean;
  monitors: ReadinessMonitor[];
}

export function parseReadinessMonitors(raw: string | string[]): ReadinessResult {
  const lines = Array.isArray(raw) ? raw : splitLines(raw);
  const data = findResponse(toMessages(lines), [0x41, 0x01]);
  if (!data || data.length < 4) return { milActive: false, dtcCount: 0, isDiesel: false, monitors: [] };

  const [a, b, c, d] = data;
  const milActive = (a & 0x80) !== 0;
  const dtcCount = a & 0x7f;
  const isDiesel = (b & 0x08) !== 0;

  const cont = (supportBit: number, incompleteBit: number): ReadinessMonitor['status'] =>
    (b & supportBit) === 0 ? 'not_supported' : (b & incompleteBit) ? 'not_ready' : 'ready';
  const nonCont = (bit: number): ReadinessMonitor['status'] =>
    (c & bit) === 0 ? 'not_supported' : (d & bit) ? 'not_ready' : 'ready';

  const monitors: ReadinessMonitor[] = [
    { id: 'misfire', name: 'Misfire', status: cont(0x01, 0x10), description: 'Detects cylinder misfires', isContinuous: true },
    { id: 'fuel', name: 'Fuel System', status: cont(0x02, 0x20), description: 'Air/fuel closed-loop control', isContinuous: true },
    { id: 'comp', name: 'Components', status: cont(0x04, 0x40), description: 'Sensors, switches, solenoids, relays', isContinuous: true },
  ];

  if (!isDiesel) {
    monitors.push(
      { id: 'catalyst', name: 'Catalyst', status: nonCont(0x01), description: 'Catalytic converter efficiency', isContinuous: false },
      { id: 'heated_catalyst', name: 'Heated Catalyst', status: nonCont(0x02), description: 'Catalyst heater system', isContinuous: false },
      { id: 'evap', name: 'EVAP System', status: nonCont(0x04), description: 'Fuel vapour leak test', isContinuous: false },
      { id: 'sec_air', name: 'Secondary Air', status: nonCont(0x08), description: 'Fresh-air injection to exhaust', isContinuous: false },
      { id: 'ac', name: 'A/C Refrigerant', status: nonCont(0x10), description: 'Air-conditioning system', isContinuous: false },
      { id: 'o2', name: 'Oxygen Sensor', status: nonCont(0x20), description: 'O2 sensor response and signal', isContinuous: false },
      { id: 'o2_heater', name: 'O2 Sensor Heater', status: nonCont(0x40), description: 'O2 sensor heater circuit', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT', status: nonCont(0x80), description: 'Exhaust gas recirculation / cam timing', isContinuous: false },
    );
  } else {
    monitors.push(
      { id: 'nmhc', name: 'NMHC Catalyst', status: nonCont(0x01), description: 'Non-methane hydrocarbon catalyst', isContinuous: false },
      { id: 'nox', name: 'NOx / SCR', status: nonCont(0x02), description: 'NOx after-treatment', isContinuous: false },
      { id: 'boost', name: 'Boost Pressure', status: nonCont(0x08), description: 'Turbo / boost control', isContinuous: false },
      { id: 'exh', name: 'Exhaust Gas Sensor', status: nonCont(0x20), description: 'Exhaust gas sensor', isContinuous: false },
      { id: 'pm', name: 'PM Filter', status: nonCont(0x40), description: 'Particulate filter', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT', status: nonCont(0x80), description: 'Exhaust gas recirculation / cam timing', isContinuous: false },
    );
  }

  return { milActive, dtcCount, isDiesel, monitors };
}

// ---------------------------------------------------------------------------------------------
// VIN (Mode 09 PID 02)
// ---------------------------------------------------------------------------------------------

export function parseVinResponse(raw: string | string[]): string | null {
  const lines = Array.isArray(raw) ? raw : splitLines(raw);
  const messages = toMessages(lines);

  const chars: number[] = [];
  for (const m of messages) {
    if (m[0] !== 0x49 || m[1] !== 0x02) continue;
    // 49 02 <count/sequence> <data...>
    for (const b of m.slice(3)) chars.push(b);
  }

  // Some adapters hand back plain ASCII instead of hex
  let text = chars.filter(b => (b >= 48 && b <= 57) || (b >= 65 && b <= 90)).map(b => String.fromCharCode(b)).join('');
  if (text.length < 17) {
    const joined = lines.join(' ').toUpperCase();
    const direct = joined.match(/[A-HJ-NPR-Z0-9]{17}/);
    if (direct) text = direct[0];
  }

  const strict = text.match(/[A-HJ-NPR-Z0-9]{17}/);
  if (strict) return strict[0];
  const relaxed = text.match(/[A-Z0-9]{17}/);
  return relaxed ? relaxed[0] : null;
}

// ---------------------------------------------------------------------------------------------
// Mode 02 freeze frame
// ---------------------------------------------------------------------------------------------

/** Decodes the reply to "02 <pid> 00": 42 <pid> <frame> <data...> */
export function decodeFreezeFramePid(pid: string, lines: string[]): number | null {
  const pidByte = parseInt(pid.slice(2, 4), 16);
  const data = findResponse(toMessages(lines), [0x42, pidByte]);
  if (!data || data.length < 2) return null;
  const payload = data.slice(1); // drop frame number
  const def = PID_DEFINITIONS[pid];
  if (!def || payload.length < def.bytes) return null;
  const v = def.decode(payload);
  return typeof v === 'number' ? v : parseFloat(v as string);
}

export function decodeFreezeFrameDtc(lines: string[]): string | null {
  const data = findResponse(toMessages(lines), [0x42, 0x02]);
  if (!data || data.length < 3) return null;
  if (data[1] === 0 && data[2] === 0) return null;
  return formatDtc(data[1], data[2]);
}

export function buildFreezeFrame(dtc: string, values: Record<string, number>): FreezeFrameData {
  return {
    dtc,
    timestamp: 'Captured by ECU when the code set',
    rpm: values['010C'] ?? 0,
    speed: values['010D'] ?? 0,
    coolantTempF: values['0105'] ?? 0,
    engineLoadPct: values['0104'] ?? 0,
    stftBank1Pct: values['0106'] ?? 0,
    ltftBank1Pct: values['0107'] ?? 0,
    throttlePosPct: values['0111'] ?? 0,
    fuelPressurePsi: values['010A'],
    intakeTempF: values['010F'],
  };
}

// ---------------------------------------------------------------------------------------------
// Mode 06 on-board monitor results
// ---------------------------------------------------------------------------------------------

const MID_NAMES: Record<number, { name: string; component: string; cylinder?: number }> = {
  0x01: { name: 'O2 Sensor B1S1 Monitor', component: 'Oxygen sensor' },
  0x02: { name: 'O2 Sensor B1S2 Monitor', component: 'Oxygen sensor' },
  0x05: { name: 'O2 Sensor B2S1 Monitor', component: 'Oxygen sensor' },
  0x06: { name: 'O2 Sensor B2S2 Monitor', component: 'Oxygen sensor' },
  0x21: { name: 'Catalyst Bank 1', component: 'Catalytic converter' },
  0x22: { name: 'Catalyst Bank 2', component: 'Catalytic converter' },
  0x31: { name: 'EGR / VVT Monitor', component: 'EGR' },
  0x39: { name: 'EVAP 0.020in Leak', component: 'EVAP system' },
  0x3a: { name: 'EVAP 0.040in Leak', component: 'EVAP system' },
  0x3b: { name: 'EVAP 0.090in Leak', component: 'EVAP system' },
  0x3c: { name: 'EVAP 0.150in Leak', component: 'EVAP system' },
  0x41: { name: 'O2 Heater B1S1', component: 'O2 sensor heater' },
  0x42: { name: 'O2 Heater B1S2', component: 'O2 sensor heater' },
  0x45: { name: 'O2 Heater B2S1', component: 'O2 sensor heater' },
  0x46: { name: 'O2 Heater B2S2', component: 'O2 sensor heater' },
  0xa1: { name: 'Misfire - All Cylinders', component: 'Ignition / combustion' },
};
for (let cyl = 1; cyl <= 12; cyl++) {
  MID_NAMES[0xa1 + cyl] = { name: `Misfire - Cylinder ${cyl}`, component: 'Ignition / combustion', cylinder: cyl };
}

/** Unit-and-scaling IDs I am sure about. Anything else is shown as a raw count. */
const UAS: Record<number, { scale: number; unit: string; signed?: boolean }> = {
  0x01: { scale: 1, unit: 'counts' },
  0x02: { scale: 0.1, unit: '' },
  0x03: { scale: 0.01, unit: '' },
  0x04: { scale: 0.001, unit: '' },
  0x05: { scale: 0.0000305, unit: '' },
  0x06: { scale: 0.000305, unit: '' },
  0x07: { scale: 0.25, unit: 'rpm' },
  0x0a: { scale: 0.122, unit: 'mV' },
  0x0b: { scale: 0.001, unit: 'V' },
  0x0c: { scale: 0.01, unit: 'V' },
  0x10: { scale: 1, unit: 'ms' },
  0x11: { scale: 0.01, unit: 'ms' },
  0x12: { scale: 0.001, unit: 'ms' },
};

export function parseMode06SupportMask(lines: string[], base: number): number[] {
  const data = findResponse(toMessages(lines), [0x46, base]);
  const out: number[] = [];
  if (!data || data.length < 4) return out;
  for (let i = 0; i < 4; i++) {
    for (let bit = 0; bit < 8; bit++) {
      if ((data[i] >> (7 - bit)) & 1) out.push(base + i * 8 + bit + 1);
    }
  }
  return out;
}

// Mode 06 on older protocols (ISO 9141, KWP, J1850): 46 <TID> <CID> <value hi lo> <limit hi lo>

const LEGACY_TID_NAMES: Record<number, string> = {
  0x01: 'O2 sensor: rich-to-lean threshold voltage',
  0x02: 'O2 sensor: lean-to-rich threshold voltage',
  0x03: 'O2 sensor: low voltage for switch time',
  0x04: 'O2 sensor: high voltage for switch time',
  0x05: 'O2 sensor: rich-to-lean switch time',
  0x06: 'O2 sensor: lean-to-rich switch time',
  0x07: 'O2 sensor: minimum voltage',
  0x08: 'O2 sensor: maximum voltage',
  0x09: 'O2 sensor: time between transitions',
  0x0a: 'O2 sensor: period',
};

/**
 * Raw results of the older Mode 06 format. The limit type and units depend on the test, so these are
 * reported as measured (status "in_progress" means "not judged") instead of guessing pass or fail.
 */
export function parseMode06Legacy(lines: string[]): Mode06Item[] {
  const items: Mode06Item[] = [];
  for (const msg of toMessages(lines)) {
    if (msg[0] !== 0x46 || msg.length < 7) continue;
    const tid = msg[1];
    const cid = msg[2];
    const value = (msg[3] << 8) | msg[4];
    const limit = (msg[5] << 8) | msg[6];
    const isMax = (cid & 0x80) !== 0;
    items.push({
      id: `legacy-${tid.toString(16)}-${cid.toString(16)}`,
      name: LEGACY_TID_NAMES[tid] ?? `Test 0x${tid.toString(16).toUpperCase()}`,
      component: `Component 0x${(cid & 0x7f).toString(16).toUpperCase().padStart(2, '0')}`,
      currentValue: value,
      minLimit: isMax ? undefined : limit,
      maxLimit: isMax ? limit : undefined,
      unit: 'raw',
      status: 'in_progress',
    });
  }
  return items;
}

export function parseMode06Results(lines: string[]): Mode06Item[] {
  const items: Mode06Item[] = [];
  for (const msg of toMessages(lines)) {
    if (msg[0] !== 0x46) continue;
    const body = msg.slice(1);
    // Records are 9 bytes: MID, TID, UASID, value(2), min(2), max(2)
    for (let i = 0; i + 9 <= body.length; i += 9) {
      const [mid, tid, uasId] = [body[i], body[i + 1], body[i + 2]];
      const word = (o: number) => (body[i + o] << 8) | body[i + o + 1];
      const signed = (uasId & 0x80) !== 0;
      const uas = UAS[uasId & 0x7f] ?? { scale: 1, unit: 'raw' };
      const conv = (raw: number) => {
        const v = signed && raw > 0x7fff ? raw - 0x10000 : raw;
        return Number((v * uas.scale).toFixed(4));
      };
      const tv = conv(word(3));
      const min = conv(word(5));
      const max = conv(word(7));
      if (mid === 0 && tid === 0 && word(3) === 0 && word(5) === 0 && word(7) === 0) continue;
      const known = MID_NAMES[mid];
      items.push({
        id: `${mid.toString(16)}-${tid.toString(16)}`,
        name: `${known?.name ?? `Monitor 0x${mid.toString(16).toUpperCase()}`} (test ${tid.toString(16).toUpperCase()})`,
        cylinder: known?.cylinder,
        component: known?.component ?? 'On-board monitor',
        currentValue: tv,
        minLimit: min,
        maxLimit: max,
        unit: uas.unit,
        status: tv >= min && tv <= max ? 'pass' : 'fail',
      });
    }
  }
  return items;
}
