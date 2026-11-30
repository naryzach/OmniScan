import { Capacitor } from '@capacitor/core';
import { BackgroundMode } from '@anuradev/capacitor-background-mode';

export interface DriveTelemetrySummary {
  rpm: number;
  speedMph: number;
  coolantTempF: number;
  sampleCount: number;
}

class BackgroundDriveService {
  private isActive = false;
  private isEnabledByUser = true;
  private lastNotificationUpdate = 0;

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

    try {
      // 1. Ensure notification permission on Android 13+
      try {
        const perm = await BackgroundMode.checkNotificationsPermission();
        if (perm.notifications !== 'granted') {
          await BackgroundMode.requestNotificationsPermission();
        }
      } catch (err) {
        console.warn('Notification permission check warning:', err);
      }

      // Proactively request battery optimization exemption so OxygenOS/Android Doze mode doesn't kill the background loop
      try {
        await this.requestBatteryOptimizationExemption();
      } catch (err) {
        console.warn('Battery optimization request warning:', err);
      }

      // 2. Enable native foreground service and prevent Android webview timer throttling
      await BackgroundMode.enable({
        title: 'OmniScan is recording',
        text: 'Recording the drive while the screen is off',
        subText: 'Connected to your car',
        color: '06B6D4',
        silent: true,
        disableWebViewOptimization: true,
        allowClose: false
      });

      // Explicitly disable WebView optimization to guarantee fast 40ms OBD poll loop in background
      try {
        await BackgroundMode.disableWebViewOptimizations();
      } catch {}

      this.isActive = true;
      this.lastNotificationUpdate = Date.now();
      return true;
    } catch (err) {
      console.error('Failed to enable Background Drive Mode:', err);
      this.isActive = false;
      return false;
    }
  }

  /**
   * Throttled update to the persistent Android status bar notification
   * Displays real-time live telemetry during the driven test
   */
  public async updateLiveStats(stats: DriveTelemetrySummary) {
    if (!this.isActive || !this.isSupported()) return;

    const now = Date.now();
    // Throttle notification updates to once every 1.5 seconds to avoid Android OS notification spam
    if (now - this.lastNotificationUpdate < 1500) return;
    this.lastNotificationUpdate = now;

    try {
      await BackgroundMode.updateNotification({
        title: `OmniScan · ${stats.speedMph} mph`,
        text: `${stats.rpm} RPM • ${stats.coolantTempF}°F • ${stats.sampleCount} Samples Logged`,
        subText: 'Recording the drive'
      });
    } catch (err) {
      // Non-critical if notification update drops a frame
    }
  }

  /**
   * Stops the native foreground service and removes notification when session ends
   */
  public async stop(): Promise<void> {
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
