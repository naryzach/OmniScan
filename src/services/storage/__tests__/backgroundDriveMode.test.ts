import { describe, it, expect, vi, beforeEach } from 'vitest';

const bg = vi.hoisted(() => ({
  enable: vi.fn(async () => {}),
  disable: vi.fn(async () => {}),
  battery: vi.fn(async () => ({ enabled: true })),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@anuradev/capacitor-background-mode', () => ({
  BackgroundMode: {
    checkNotificationsPermission: async () => ({ notifications: 'granted' }),
    requestNotificationsPermission: async () => ({ notifications: 'granted' }),
    requestDisableBatteryOptimizations: bg.battery,
    enable: bg.enable,
    disable: bg.disable,
    disableWebViewOptimizations: async () => {},
  },
}));

let service: typeof import('../backgroundDriveMode').backgroundDriveService;

beforeEach(async () => {
  vi.clearAllMocks();
  bg.battery.mockImplementation(async () => ({ enabled: true })); // the user said no
  vi.resetModules();
  service = (await import('../backgroundDriveMode')).backgroundDriveService;
});

describe('recording with the screen off', () => {
  it('asks about battery use once, not on every reconnect', async () => {
    await service.start();
    await service.start();
    await service.start();
    expect(bg.battery).toHaveBeenCalledTimes(1);
    expect(service.isRunning()).toBe(true);
  });

  it('does not start after the user has disconnected with the question still open', async () => {
    let answer: (v: { enabled: boolean }) => void = () => {};
    bg.battery.mockImplementation(() => new Promise(res => { answer = res; }));
    const starting = service.start();
    await vi.waitFor(() => expect(bg.battery).toHaveBeenCalled());
    await service.stop();
    answer({ enabled: true });
    await starting;
    expect(bg.enable).not.toHaveBeenCalled();
    expect(service.isRunning()).toBe(false);
  });
});
