export interface SavedObdDevice {
  deviceId: string;
  name: string;
  lastConnected: string;
  adapterBrand?: string;
  preferredProtocol?: string;
  vin?: string;
}

const STORAGE_KEY = 'omniscan_saved_devices';
const AUTO_RECONNECT_KEY = 'omniscan_auto_reconnect';

export const DeviceStorage = {
  getSavedDevices(): SavedObdDevice[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  getLastDevice(): SavedObdDevice | null {
    const list = this.getSavedDevices();
    return list.length > 0 ? list[0] : null;
  },

  saveDevice(device: { deviceId: string; name: string; adapterBrand?: string; preferredProtocol?: string; vin?: string }) {
    try {
      const existing = this.getSavedDevices().find(d => d.deviceId === device.deviceId);
      const list = this.getSavedDevices().filter(d => d.deviceId !== device.deviceId);
      const updated: SavedObdDevice = {
        deviceId: device.deviceId,
        name: device.name || 'OBD-II Sensor',
        lastConnected: new Date().toISOString(),
        adapterBrand: device.adapterBrand || existing?.adapterBrand,
        preferredProtocol: device.preferredProtocol || existing?.preferredProtocol,
        vin: device.vin || existing?.vin
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify([updated, ...list].slice(0, 10)));
    } catch (e) {
      console.warn('Failed to save device to localStorage:', e);
    }
  },

  setPreferredProtocol(deviceId: string, protocol: string) {
    try {
      const list = this.getSavedDevices();
      const target = list.find(d => d.deviceId === deviceId);
      if (target) {
        target.preferredProtocol = protocol;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      console.warn('Failed to set preferred protocol:', e);
    }
  },

  getPreferredProtocol(deviceId: string): string | undefined {
    const target = this.getSavedDevices().find(d => d.deviceId === deviceId);
    return target?.preferredProtocol;
  },

  removeDevice(deviceId: string) {
    try {
      const list = this.getSavedDevices().filter(d => d.deviceId !== deviceId);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn('Failed to remove device from localStorage:', e);
    }
  },

  /** On by default: with a saved adapter the app reconnects by itself when it opens. */
  getAutoReconnect(): boolean {
    try {
      const v = localStorage.getItem(AUTO_RECONNECT_KEY);
      return v === null ? true : v === 'true';
    } catch {
      return false;
    }
  },

  setAutoReconnect(enabled: boolean) {
    try {
      localStorage.setItem(AUTO_RECONNECT_KEY, enabled ? 'true' : 'false');
    } catch { /* ignore */ }
  }
};
