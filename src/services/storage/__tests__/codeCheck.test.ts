import { describe, it, expect } from 'vitest';
import { reconcileCodes } from '../../../state/codeCheck';
import { DTC } from '../../../types/obd';

const dtc = (code: string, type: DTC['type'] = 'confirmed'): DTC => ({ code, type, description: code, severity: 'moderate' });
const codes = (list: DTC[]) => list.map(d => `${d.code}:${d.type}`);

describe('background code check', () => {
  it('accepts a shorter list when the ECU demonstrably answered', () => {
    expect(reconcileCodes([dtc('P0303', 'pending')], [], true)).toEqual([]);
  });

  it('does not blank the list when the answer is doubtful (ECU going to sleep at key-off)', () => {
    expect(codes(reconcileCodes([dtc('P0303', 'pending'), dtc('P0171')], [], false))).toEqual(['P0303:pending', 'P0171:confirmed']);
  });

  it('still adds a new code from a doubtful read, without duplicating known ones', () => {
    const merged = reconcileCodes([dtc('P0171')], [dtc('P0171'), dtc('P0420')], false);
    expect(codes(merged)).toEqual(['P0171:confirmed', 'P0420:confirmed']);
  });
});
