export interface AdapterProfile {
  id: string;
  name: string;
  brand: string;
  connectionType: 'ble' | 'serial' | 'both';
  chipset: string;
  description: string;
  serviceUuids?: string[];
  defaultBaudRate?: number;
  badgeColor: string;
  tested: boolean;
}

export const SUPPORTED_ADAPTERS: AdapterProfile[] = [
  {
    id: 'fixd',
    name: 'FIXD OBD-II Sensor (Gen 1 & Gen 2)',
    brand: 'FIXD',
    connectionType: 'ble',
    chipset: 'TI CC2541 / Nordic nRF51',
    description: 'Proprietary consumer sensor unlocked for full Mode 01-09 diagnostics.',
    serviceUuids: [
      '0000fff0-0000-1000-8000-00805f9b34fb',
      '0000ffe0-0000-1000-8000-00805f9b34fb',
      '0000fee0-0000-1000-8000-00805f9b34fb',
      '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
    ],
    badgeColor: 'cyan',
    tested: true
  },
  {
    id: 'veepeak-ble',
    name: 'Veepeak OBDCheck BLE / BLE+',
    brand: 'Veepeak',
    connectionType: 'ble',
    chipset: 'Nordic nRF52832',
    description: 'High-speed BLE 4.0 adapter with low power standby and fast PID streaming.',
    serviceUuids: [
      '0000fff0-0000-1000-8000-00805f9b34fb',
      '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
    ],
    badgeColor: 'blue',
    tested: true
  },
  {
    id: 'carista',
    name: 'Carista OBD Adapter',
    brand: 'Carista',
    connectionType: 'ble',
    chipset: 'Custom ELM327 BLE',
    description: 'Popular multi-platform Bluetooth LE scanner with high CAN-bus stability.',
    serviceUuids: [
      '0000fff0-0000-1000-8000-00805f9b34fb',
      '000018f0-0000-1000-8000-00805f9b34fb'
    ],
    badgeColor: 'amber',
    tested: true
  },
  {
    id: 'obdlink-cx',
    name: 'OBDLink CX / MX+ Bluetooth',
    brand: 'OBDLink',
    connectionType: 'both',
    chipset: 'STN11xx / STN22xx',
    description: 'Professional high-bandwidth adapter supporting 115200+ baud and large CAN buffers.',
    serviceUuids: [
      '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
      '0000fff0-0000-1000-8000-00805f9b34fb'
    ],
    defaultBaudRate: 115200,
    badgeColor: 'emerald',
    tested: true
  },
  {
    id: 'vgate-icar',
    name: 'Vgate iCar Pro / vLinker MC+',
    brand: 'Vgate',
    connectionType: 'both',
    chipset: 'ARM Cortex-M3 (ELM327 v2.2)',
    description: 'Ultra-low battery drain auto-sleep adapter with full AT command set.',
    serviceUuids: [
      '0000fff0-0000-1000-8000-00805f9b34fb',
      '0000ffe0-0000-1000-8000-00805f9b34fb'
    ],
    defaultBaudRate: 38400,
    badgeColor: 'purple',
    tested: true
  },
  {
    id: 'lelink',
    name: 'LELink / LELink 2 Configurable BLE',
    brand: 'LELink',
    connectionType: 'ble',
    chipset: 'HM-10 BLE 4.0',
    description: 'Configurable low-energy scanner using standard 0xFFE0 serial services.',
    serviceUuids: [
      '0000ffe0-0000-1000-8000-00805f9b34fb'
    ],
    badgeColor: 'indigo',
    tested: true
  },
  {
    id: 'bafx-classic',
    name: 'BAFX Products Bluetooth (Classic SPP)',
    brand: 'BAFX',
    connectionType: 'serial',
    chipset: 'Microchip PIC18F25K80',
    description: 'Best-selling Bluetooth Classic OBD2 scanner. Connects via Web Serial virtual COM port.',
    defaultBaudRate: 38400,
    badgeColor: 'orange',
    tested: true
  },
  {
    id: 'generic-elm327',
    name: 'Generic ELM327 (v1.5 / v2.1) BLE & Serial',
    brand: 'Universal',
    connectionType: 'both',
    chipset: 'PIC18F25K80 / Clone Microcontroller',
    description: 'Standard ubiquitous transparent UART clones found worldwide on Amazon/eBay.',
    serviceUuids: [
      '0000fff0-0000-1000-8000-00805f9b34fb',
      '0000ffe0-0000-1000-8000-00805f9b34fb',
      '0000fee0-0000-1000-8000-00805f9b34fb',
      '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
    ],
    defaultBaudRate: 38400,
    badgeColor: 'slate',
    tested: true
  },
  {
    id: 'usb-cable',
    name: 'USB OBD-II Diagnostic Cable (FTDI / CH340)',
    brand: 'Universal USB',
    connectionType: 'serial',
    chipset: 'FTDI FT232R / CH340 / CP2102',
    description: 'Wired USB cable for rock-solid high-speed telemetry and programming.',
    defaultBaudRate: 38400,
    badgeColor: 'teal',
    tested: true
  }
];

export function detectAdapterProfile(deviceName?: string, serviceUuid?: string): AdapterProfile {
  if (!deviceName) return SUPPORTED_ADAPTERS.find(a => a.id === 'generic-elm327')!;
  const name = deviceName.toUpperCase();

  if (name.includes('FIXD')) return SUPPORTED_ADAPTERS.find(a => a.id === 'fixd')!;
  if (name.includes('VEEPEAK')) return SUPPORTED_ADAPTERS.find(a => a.id === 'veepeak-ble')!;
  if (name.includes('CARISTA')) return SUPPORTED_ADAPTERS.find(a => a.id === 'carista')!;
  if (name.includes('OBDLINK')) return SUPPORTED_ADAPTERS.find(a => a.id === 'obdlink-cx')!;
  if (name.includes('VGATE') || name.includes('ICAR') || name.includes('VLINKER')) return SUPPORTED_ADAPTERS.find(a => a.id === 'vgate-icar')!;
  if (name.includes('LELINK')) return SUPPORTED_ADAPTERS.find(a => a.id === 'lelink')!;
  if (name.includes('BAFX')) return SUPPORTED_ADAPTERS.find(a => a.id === 'bafx-classic')!;

  return SUPPORTED_ADAPTERS.find(a => a.id === 'generic-elm327')!;
}
