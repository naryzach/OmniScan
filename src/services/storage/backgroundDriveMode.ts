import { Capacitor } from '@capacitor/core';
import { BackgroundMode } from '@anuradev/capacitor-background-mode';

class BackgroundDriveService {
  private isActive = false;
  private isEnabledByUser = true;
  /** Android's permission questions come up once per app run, not again on every reconnect during a drive. */
  private asked = false;
  /** Goes up with every start and stop, so a stop while Android's questions are open is not undone afterward. */
  private turn = 0;

  constructor() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const saved = localStorage.getItem('omniscan_background_drive_mode');
        if (saved !== null) {
          this.isEnabledByUser = saved === 'true';
        }
      }
    } catch { /* ignore in non-browser env */ }
  }

  public isSupported(): boolean {
    return Capacitor.isNativePlatform();
  }

  public isEnabled(): boolean {
    return this.isEnabledByUser;
  }

  public isRunning(): boolean {
    return this.isActive;
  }

  public setEnabled(enabled: boolean) {
    this.isEnabledByUser = enabled;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem('omniscan_background_drive_mode', String(enabled));
      }
    } catch { /* ignore */ }
    if (!enabled && this.isActive) {
      this.stop();
    }
  }

  /**
   * Starts background drive test execution with foreground service and persistent notification.
   * Keeps CPU and WebView JavaScript running when screen is turned off or phone navigates to Maps.
   */
  public async start(): Promise<boolean> {
    if (!this.isSupported() || !this.isEnabledByUser) {
      return false;
    }

    const mine = ++this.turn;
    try {
      if (!this.asked) {
        this.asked = true;
        await this.askPermissions();
        if (mine !== this.turn) return this.isActive; // disconnected (or started again) while the questions were open
      }

      // Native foreground service; also called on a reconnect, in case Android ended it meanwhile
      await BackgroundMode.enable({
        // replaced within seconds by the car's details (state/statusNotification.ts)
        title: 'OmniScan',
        text: 'Connected to your adapter',
        color: '0B5CAD',
        silent: true,
        disableWebViewOptimization: true,
        allowClose: false
      });
      this.isActive = true;

      // Explicitly disable WebView optimization to guarantee fast 40ms OBD poll loop in background
      try {
        await BackgroundMode.disableWebViewOptimizations();
      } catch {}
      return this.isActive;
    } catch (err) {
      console.error('Failed to enable Background Drive Mode:', err);
      this.isActive = false;
      return false;
    }
  }

  private async askPermissions(): Promise<void> {
    // Notifications (Android 13+)
    try {
      const perm = await BackgroundMode.checkNotificationsPermission();
      if (perm.notifications !== 'granted') {
        await BackgroundMode.requestNotificationsPermission();
      }
    } catch (err) {
      console.warn('Notification permission check warning:', err);
    }

    // Battery optimization exemption, so OxygenOS/Android Doze mode doesn't kill the background loop
    try {
      await this.requestBatteryOptimizationExemption();
    } catch (err) {
      console.warn('Battery optimization request warning:', err);
    }
  }

  /**
   * Stops the native foreground service and removes notification when session ends
   */
  public async stop(): Promise<void> {
    this.turn++;
    if (!this.isActive || !this.isSupported()) return;

    try {
      await BackgroundMode.disable();
    } catch (err) {
      console.error('Error disabling Background Mode:', err);
    } finally {
      this.isActive = false;
    }
  }

  /**
   * Requests battery optimization exemption so Android does not kill long 30+ minute drive cycles
   */
  public async requestBatteryOptimizationExemption(): Promise<boolean> {
    if (!this.isSupported()) return false;
    try {
      const res = await BackgroundMode.requestDisableBatteryOptimizations();
      return !res.enabled;
    } catch (err) {
      console.warn('Battery optimization request error:', err);
      return false;
    }
  }
}

export const backgroundDriveService = new BackgroundDriveService();
