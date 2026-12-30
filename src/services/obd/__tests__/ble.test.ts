import { describe, it, expect, vi, beforeEach } from 'vitest';

const ble = vi.hoisted(() => ({
  enabled: true,
  requestEnable: vi.fn(async () => {}),
  disconnect: vi.fn(async () => {}),
  startNotifications: vi.fn(async () => {}),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor-community/bluetooth-le', () => ({
  BluetoothLe: {
    initialize: async () => {},
    isEnabled: async () => ({ value: ble.enabled }),
    requestEnable: ble.requestEnable,
    disconnect: ble.disconnect,
  },
  BleClient: {
    connect: async () => { if (!ble.enabled) throw new Error('Bluetooth is off'); },
    getServices: async () => [{
      uuid: '0000fff0-0000-1000-8000-00805f9b34fb',
      characteristics: [
        { uuid: '0000fff1-0000-1000-8000-00805f9b34fb', properties: { notify: true } },
        { uuid: '0000fff2-0000-1000-8000-00805f9b34fb', properties: { write: true } },
      ],
    }],
    startNotifications: ble.startNotifications,
    stopNotifications: async () => {},
  },
  textToDataView: (s: string) => new DataView(new TextEncoder().encode(s).buffer),
  dataViewToText: (v: DataView) => new TextDecoder().decode(v),
}));

import { BleTransport } from '../transports/ble';

beforeEach(() => {
  ble.enabled = true;
  ble.requestEnable.mockClear();
  ble.disconnect.mockClear();
  ble.startNotifications.mockReset();
  ble.startNotifications.mockImplementation(async () => {});
});

describe('BleTransport on Android', () => {
  it('asks to turn Bluetooth on when the user connects, but not on every reconnect', async () => {
    ble.enabled = false;
    await expect(BleTransport.connect('AA', 'FIXD')).rejects.toThrow();
    expect(ble.requestEnable).toHaveBeenCalledTimes(1);

    await expect(BleTransport.connect('AA', 'FIXD', { askToEnable: false })).rejects.toThrow(/Bluetooth is off/);
    expect(ble.requestEnable).toHaveBeenCalledTimes(1);
  });

  it('lets go of the adapter when its replies cannot be switched on', async () => {
    ble.startNotifications.mockImplementation(async () => { throw new Error('GATT error 133'); });
    await expect(BleTransport.connect('AA', 'FIXD')).rejects.toThrow(/133/);
    expect(ble.disconnect).toHaveBeenCalledWith({ deviceId: 'AA' });
  });
});
