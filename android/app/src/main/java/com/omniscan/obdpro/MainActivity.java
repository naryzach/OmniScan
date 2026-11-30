package com.omniscan.obdpro;

import android.os.Bundle;
import android.os.PowerManager;
import android.util.Log;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "OmniScan";
    /** Longest a single stretch of keeping the CPU awake may last; it is taken again every time the app comes back to the screen. */
    private static final long WAKE_LOCK_MAX_MS = 8L * 60L * 60L * 1000L;

    private PowerManager.WakeLock wakeLock;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        keepAwake();
    }

    @Override
    public void onResume() {
        super.onResume();
        keepAwake();
    }

    /** Drive logging has to carry on with the screen off, so the CPU is kept awake, but never without a time limit. */
    private void keepAwake() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm == null) return;
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OmniScan:MainWakeLock");
                wakeLock.setReferenceCounted(false);
            }
            if (!wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_MAX_MS);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not take the wake lock", e);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Prevent Chromium WebView from throttling or freezing JS timers when screen turns off
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // Ensure WebView timers continue executing during screen lock / background drive tests
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
            getBridge().getWebView().dispatchWindowVisibilityChanged(View.VISIBLE);
        }
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {}
        }
        wakeLock = null;
        super.onDestroy();
    }
}
