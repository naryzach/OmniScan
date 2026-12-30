import { Capacitor } from '@capacitor/core';
import { BleClient, BluetoothLe, textToDataView, dataViewToText } from '@capacitor-community/bluetooth-le';
import { ObdTransport, BLUETOOTH_OFF, sleep } from '../transport';

/** Services that ELM327-style BLE adapters expose their serial bridge on. */
export const OBD_BLE_SERVICES = [
  '0000fff0-0000-1000-8000-00805f9b34fb', // Veepeak, many generic adapters
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / CC2541 (LELink, Vgate, ...)
  '0000fee0-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  '000018f0-0000-1000-8000-00805f9b34fb', // Carista
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip ISSC transparent UART
];

/** Known write / notify characteristic prefixes per service (lower case). */
const KNOWN_LAYOUTS: { service: string; write: string[]; notify: string[] }[] = [
  { service: '0000fff0', write: ['0000fff2', '0000fff1'], notify: ['0000fff1', '0000fff2'] },
  { service: '0000ffe0', write: ['0000ffe1'], notify: ['0000ffe1'] },
  { service: '6e400001', write: ['6e400002'], notify: ['6e400003'] },
  { service: '49535343-fe7d', write: ['49535343-8841'], notify: ['49535343-1e4d'] },
];

const GENERIC_SERVICES = ['00001800', '00001801', '0000180a', '0000180f'];

export interface GattChar {
  uuid: string;
  properties: { write?: boolean; writeWithoutResponse?: boolean; notify?: boolean; indicate?: boolean };
}
export interface GattService {
  uuid: string;
  characteristics: GattChar[];
}
export interface GattChoice {
  service: string;
  write: string;
  notify: string;
  writeWithResponse: boolean;
}

const canWrite = (c: GattChar) => !!(c.properties.write || c.properties.writeWithoutResponse);
const canNotify = (c: GattChar) => !!(c.properties.notify || c.properties.indicate);
const starts = (uuid: string, prefix: string) => uuid.toLowerCase().startsWith(prefix);

/** Chooses the service and TX/RX characteristics of the serial bridge. Exported for tests. */
export function chooseGattBridge(services: GattService[]): GattChoice | null {
  const usable = services.filter(s => !GENERIC_SERVICES.some(g => starts(s.uuid, g)));

  const tryService = (svc: GattService): GattChoice | null => {
    const layout = KNOWN_LAYOUTS.find(l => starts(svc.uuid, l.service));
    let notify: GattChar | undefined;
    let write: GattChar | undefined;
    if (layout) {
      for (const p of layout.notify) {
        notify = svc.characteristics.find(c => starts(c.uuid, p) && canNotify(c));
        if (notify) break;
      }
      for (const p of layout.write) {
        write = svc.characteristics.find(c => starts(c.uuid, p) && canWrite(c));
        if (write) break;
      }
    }
    notify = notify ?? svc.characteristics.find(canNotify);
    write = write ?? svc.characteristics.find(c => canWrite(c) && c !== notify) ?? (notify && canWrite(notify) ? notify : undefined);
    if (!notify || !write) return null;
    return {
      service: svc.uuid,
      write: write.uuid,
      notify: notify.uuid,
      writeWithResponse: !!write.properties.write,
    };
  };

  // Preferred services first, in the order we know them
  for (const known of OBD_BLE_SERVICES) {
    const svc = usable.find(s => s.uuid.toLowerCase() === known || starts(s.uuid, known.slice(0, 8)));
    const choice = svc && tryService(svc);
    if (choice) return choice;
  }
  for (const svc of usable) {
    const choice = tryService(svc);
    if (choice) return choice;
  }
  return null;
}

// Web Bluetooth (desktop browser) hands out device objects that must be reused to connect.
const webDevices = new Map<string, any>();

export interface PickedDevice {
  deviceId: string;
  name: string;
}

let bleInitialized = false;
let connectGen = 0;
let activeConnectingDeviceId: string | null = null;

/**
 * Aborts any in-flight BleTransport.connect() retry loop and immediately tells the native
 * BluetoothLe plugin (bypassing BleClient's serial queue) to disconnect the pending GATT
 * attempt so scanning/picking another device is never blocked.
 */
export function cancelPendingBleConnect(): void {
  connectGen++;
  const id = activeConnectingDeviceId;
  activeConnectingDeviceId = null;
  if (id && Capacitor.isNativePlatform()) {
    void BluetoothLe.disconnect({ deviceId: id }).catch(() => {});
  }
}

/** `ask`: show Android's "turn on Bluetooth" question if it is off. */
export async function ensureBluetoothReady(ask = true): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  // Use raw BluetoothLe calls so readiness checks never stall behind an in-flight connect in BleClient's queue.
  if (!bleInitialized) {
    await BluetoothLe.initialize({ androidNeverForLocation: true });
    bleInitialized = true;
  }
  let enabled = true;
  try {
    const res = await BluetoothLe.isEnabled();
    enabled = !!res.value;
  } catch {
    // not all platforms can tell
  }
  if (enabled) return;
  if (!ask) throw new Error(BLUETOOTH_OFF);
  try {
    await BluetoothLe.requestEnable();
  } catch {
    throw new Error(BLUETOOTH_OFF); // the user said no
  }
}

export function bluetoothSupported(): boolean {
  return Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && 'bluetooth' in navigator);
}

/** Shows the system device picker. Returns null if the user canceled. */
export async function pickBleDevice(): Promise<PickedDevice | null> {
  cancelPendingBleConnect();
  if (Capacitor.isNativePlatform()) {
    await ensureBluetoothReady();
    try {
      // Bypass BleClient's serial queue so the native picker opens immediately even if an auto-reconnect was just canceled.
      const device = await BluetoothLe.requestDevice({ optionalServices: OBD_BLE_SERVICES });
      if (!device?.deviceId) return null;
      return { deviceId: device.deviceId, name: device.name || 'OBD-II Adapter' };
    } catch (err: any) {
      if (/cancel|user/i.test(String(err?.message))) return null;
      throw err;
    }
  }
  const nav: any = navigator;
  if (!nav.bluetooth) throw new Error('Web Bluetooth is not available in this browser (use Chrome or Edge).');
  try {
    const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: OBD_BLE_SERVICES });
    webDevices.set(dev.id, dev);
    return { deviceId: dev.id, name: dev.name || 'OBD-II Adapter' };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') return null;
    throw err;
  }
}

export class BleTransport implements ObdTransport {
  public readonly kind = 'ble' as const;
  public onData: (chunk: string) => void = () => {};
  public onClose: (reason?: string) => void = () => {};

  private choice: GattChoice | null = null;
  private userClosed = false;
  private webServer: any = null;
  private webWrite: any = null;

  private constructor(public readonly deviceId: string, public readonly deviceName: string) {}

  /** `askToEnable: false` for reconnects, so a phone with Bluetooth off is not asked again every few seconds. */
  public static async connect(deviceId: string, name: string, opts: { askToEnable?: boolean } = {}): Promise<BleTransport> {
    const myGen = ++connectGen;
    const t = new BleTransport(deviceId, name);
    if (Capacitor.isNativePlatform()) await t.openNative(myGen, opts.askToEnable ?? true);
    else await t.openWeb();
    return t;
  }

  private async openNative(myGen: number, askToEnable: boolean) {
    const canceled = () => myGen !== connectGen || this.userClosed;
    await ensureBluetoothReady(askToEnable);
    if (canceled()) throw new Error('Connection canceled');

    const onDisconnect = () => {
      if (this.userClosed) return;
      this.userClosed = true;
      this.onClose('Bluetooth link lost');
    };

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (canceled()) throw new Error('Connection canceled');
      activeConnectingDeviceId = this.deviceId;
      try {
        await BleClient.connect(this.deviceId, onDisconnect, { timeout: 10000 });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (activeConnectingDeviceId === this.deviceId) activeConnectingDeviceId = null;
        if (canceled()) {
          void BluetoothLe.disconnect({ deviceId: this.deviceId }).catch(() => {});
          throw new Error('Connection canceled');
        }
        try { await BluetoothLe.disconnect({ deviceId: this.deviceId }); } catch { /* ignore */ }
        await sleep(600); // Android often fails the first GATT attempt (status 133)
      } finally {
        if (activeConnectingDeviceId === this.deviceId) activeConnectingDeviceId = null;
      }
    }
    if (canceled()) {
      void BluetoothLe.disconnect({ deviceId: this.deviceId }).catch(() => {});
      throw new Error('Connection canceled');
    }
    if (lastErr) throw new Error(`Could not connect to ${this.deviceName}. Is it plugged in and in range?`);

    // connected: from here on a failure has to let go of the adapter, or it stays taken
    const letGo = async (err: unknown): Promise<never> => {
      try { await BluetoothLe.disconnect({ deviceId: this.deviceId }); } catch { /* ignore */ }
      throw err;
    };
    const services = (await BleClient.getServices(this.deviceId).catch(letGo)) as unknown as GattService[];
    if (canceled()) {
      void BluetoothLe.disconnect({ deviceId: this.deviceId }).catch(() => {});
      throw new Error('Connection canceled');
    }
    const choice = chooseGattBridge(services);
    if (!choice) {
      try { await BluetoothLe.disconnect({ deviceId: this.deviceId }); } catch { /* ignore */ }
      throw new Error('This Bluetooth device does not look like an OBD-II adapter (no serial service found).');
    }
    this.choice = choice;

    await BleClient.startNotifications(this.deviceId, choice.service, choice.notify, (value: DataView) => {
      this.onData(dataViewToText(value));
    }).catch(letGo);
  }

  private async openWeb() {
    const dev = webDevices.get(this.deviceId);
    if (!dev) throw new Error('Pick the adapter again from the Bluetooth list.');
    dev.addEventListener('gattserverdisconnected', () => {
      if (this.userClosed) return;
      this.userClosed = true;
      this.onClose('Bluetooth link lost');
    });
    this.webServer = await dev.gatt.connect();
    try {
      await this.openWebBridge();
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  private async openWebBridge() {
    const services: any[] = await this.webServer.getPrimaryServices();
    const described: GattService[] = [];
    for (const svc of services) {
      const chars: any[] = await svc.getCharacteristics();
      described.push({ uuid: svc.uuid, characteristics: chars.map(c => ({ uuid: c.uuid, properties: c.properties })) });
    }
    const choice = chooseGattBridge(described);
    if (!choice) throw new Error('This Bluetooth device does not look like an OBD-II adapter (no serial service found).');
    this.choice = choice;

    const svc = services.find(s => s.uuid === choice.service);
    const notifyChar = await svc.getCharacteristic(choice.notify);
    this.webWrite = await svc.getCharacteristic(choice.write);
    await notifyChar.startNotifications();
    notifyChar.addEventListener('characteristicvaluechanged', (e: any) => {
      this.onData(new TextDecoder().decode(e.target.value));
    });
  }

  public async write(data: string): Promise<void> {
    if (this.userClosed || !this.choice) throw new Error('Bluetooth link is closed');
    // 20 bytes fits the default ATT payload on every adapter
    for (let i = 0; i < data.length; i += 20) {
      const part = data.slice(i, i + 20);
      if (Capacitor.isNativePlatform()) {
        const view = textToDataView(part);
        if (this.choice.writeWithResponse) {
          await BleClient.write(this.deviceId, this.choice.service, this.choice.write, view);
        } else {
          await BleClient.writeWithoutResponse(this.deviceId, this.choice.service, this.choice.write, view);
        }
      } else {
        const bytes = new TextEncoder().encode(part);
        if (this.choice.writeWithResponse) await this.webWrite.writeValueWithResponse(bytes);
        else await this.webWrite.writeValueWithoutResponse(bytes);
      }
    }
  }

  public async close(): Promise<void> {
    this.userClosed = true;
    if (Capacitor.isNativePlatform()) {
      if (this.choice) {
        try {
          await Promise.race([
            BleClient.stopNotifications(this.deviceId, this.choice.service, this.choice.notify),
            sleep(800),
          ]);
        } catch { /* ignore */ }
      }
      try {
        await Promise.race([
          BluetoothLe.disconnect({ deviceId: this.deviceId }),
          sleep(1500),
        ]);
      } catch { /* ignore */ }
    } else {
      try { this.webServer?.disconnect(); } catch { /* ignore */ }
    }
  }
}
