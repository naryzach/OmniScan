package com.omniscan.obdpro;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.ToneGenerator;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;
import android.view.KeyEvent;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import ar.com.anura.plugins.backgroundmode.BackgroundModeService;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/**
 * Ways to mark an event without looking: the volume-down key, a button in a notification and the
 * play/pause button of a headset or car. Also the buzz and beep that confirm a mark, and the status
 * notification. Each trigger is
 * only active while the web side asks for it. "trigger" events carry source, action (press/release
 * for the volume key, which can be held; tap for the others), the time and whether the app is on screen.
 */
@CapacitorPlugin(
    name = "EventTriggers",
    permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class EventTriggersPlugin extends Plugin {

    private static final String TAG = "EventTriggers";
    private static final String CHANNEL_ID = "omniscan-status";
    private static final String ACTION_MARK = "com.omniscan.obdpro.MARK_EVENT";
    private static final int NOTIFICATION_ID = 4201;

    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean volumeEnabled;
    private boolean volumeHeld;
    private boolean markButton;
    private String statusTitle = "";
    private String statusText = "";
    private boolean visible = true;
    private MediaSession mediaSession;
    private BroadcastReceiver receiver;

    @Override
    public void load() {
        // a button left over from a run that was killed would do nothing when tapped
        NotificationManagerCompat.from(getContext()).cancel(NOTIFICATION_ID);
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                // the web side counts the mark and sends the updated notification
                emit("notification", "tap", System.currentTimeMillis());
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(ACTION_MARK), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    // ---- settings -------------------------------------------------------------------------------

    @PluginMethod
    public void configure(PluginCall call) {
        final boolean volume = Boolean.TRUE.equals(call.getBoolean("volume", false));
        final boolean notification = Boolean.TRUE.equals(call.getBoolean("notification", false));
        final boolean media = Boolean.TRUE.equals(call.getBoolean("media", false));
        main.post(() -> {
            volumeEnabled = volume;
            if (!volume) releaseVolume();

            markButton = notification;
            renderStatus();

            try {
                if (media) startMediaSession();
                else stopMediaSession();
            } catch (RuntimeException e) {
                Log.w(TAG, "Media button not available", e);
            }
            call.resolve();
        });
    }

    /** The car's details for the notification; an empty title means not connected. */
    @PluginMethod
    public void showStatus(PluginCall call) {
        final String title = call.getString("title", "");
        final String text = call.getString("text", "");
        main.post(() -> {
            statusTitle = title == null ? "" : title;
            statusText = text == null ? "" : text;
            renderStatus();
            call.resolve();
        });
    }

    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    // ---- confirmation you can feel and hear -----------------------------------------------------

    @PluginMethod
    public void feedback(PluginCall call) {
        String kind = call.getString("kind", "mark");
        long[] pattern;
        int tone;
        switch (kind == null ? "mark" : kind) {
            case "recordStart":
                pattern = new long[] { 0, 50, 60, 50 };
                tone = ToneGenerator.TONE_PROP_BEEP2;
                break;
            case "recordStop":
                pattern = new long[] { 0, 220 };
                tone = ToneGenerator.TONE_PROP_ACK;
                break;
            case "error":
                pattern = new long[] { 0, 300, 120, 300 };
                tone = ToneGenerator.TONE_PROP_NACK;
                break;
            default:
                pattern = new long[] { 0, 100 };
                tone = ToneGenerator.TONE_PROP_BEEP;
        }
        if (!Boolean.FALSE.equals(call.getBoolean("buzz", true))) vibrate(pattern);
        if (!Boolean.FALSE.equals(call.getBoolean("sound", true))) beep(tone);
        call.resolve();
    }

    private void vibrate(long[] pattern) {
        Vibrator vibrator = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
        } else {
            vibrator.vibrate(pattern, -1);
        }
    }

    private void beep(int tone) {
        try {
            // the media stream, so it comes out of the car speakers when the phone is paired with them
            final ToneGenerator generator = new ToneGenerator(AudioManager.STREAM_MUSIC, 80);
            generator.startTone(tone, 250);
            main.postDelayed(generator::release, 600);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not play the tone", e);
        }
    }

    // ---- volume-down key ------------------------------------------------------------------------

    /** Called by MainActivity; true means the key was used here and must not change the volume. */
    boolean onVolumeKey(KeyEvent event) {
        if (!volumeEnabled) return false;
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() == 0) {
                volumeHeld = true;
                emit("volume", "press", System.currentTimeMillis());
            }
        } else if (event.getAction() == KeyEvent.ACTION_UP) {
            releaseVolume();
        }
        return true;
    }

    private void releaseVolume() {
        if (!volumeHeld) return;
        volumeHeld = false;
        emit("volume", "release", System.currentTimeMillis());
    }

    // ---- status notification ------------------------------------------------------------------

    /**
     * One notification for OmniScan. While the background recording notification is up, the details
     * (and the Mark button, if switched on) replace its text; otherwise ours appears for the button.
     */
    private void renderStatus() {
        Context context = getContext();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean recordingShown = false;
        for (StatusBarNotification active : manager.getActiveNotifications()) {
            if (active.getId() == BackgroundModeService.NOTIFICATION_ID) recordingShown = true;
        }
        if (recordingShown && !statusTitle.isEmpty()) {
            NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
            post(manager, BackgroundModeService.NOTIFICATION_ID);
        } else if (markButton) {
            post(manager, NOTIFICATION_ID);
        } else {
            NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
        }
    }

    private void post(NotificationManager manager, int id) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Car status", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
            manager.deleteNotificationChannel("omniscan-event-mark");
        }
        String title = statusTitle.isEmpty() ? "OmniScan" : statusTitle;
        String text = statusText.isEmpty() ? "Tap Mark when something happens" : statusText;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_omniscan)
            .setContentTitle(title)
            .setContentText(text.split("\n")[0])
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW);
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (open != null) {
            builder.setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_ID, open, PendingIntent.FLAG_IMMUTABLE));
        }
        if (markButton) {
            PendingIntent mark = PendingIntent.getBroadcast(
                context,
                0,
                new Intent(ACTION_MARK).setPackage(context.getPackageName()),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );
            builder.addAction(R.drawable.ic_stat_mark, "Mark event", mark);
        }
        Notification notification = builder.build();
        try {
            if (NotificationManagerCompat.from(context).areNotificationsEnabled()) manager.notify(id, notification);
        } catch (SecurityException e) {
            Log.w(TAG, "Notifications are not allowed", e);
        }
    }

    // ---- headset / car play-pause button --------------------------------------------------------

    private void startMediaSession() {
        if (mediaSession != null) return;
        mediaSession = new MediaSession(getContext(), "OmniScanEvents");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public boolean onMediaButtonEvent(Intent intent) {
                KeyEvent key = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                if (key == null || !isPlayPause(key.getKeyCode())) return super.onMediaButtonEvent(intent);
                // only a mark: Android keeps a held play/pause for its voice assistant
                if (key.getAction() == KeyEvent.ACTION_DOWN && key.getRepeatCount() == 0) {
                    emit("media", "tap", System.currentTimeMillis());
                }
                return true;
            }

            // some remotes send play/pause commands instead of key presses
            @Override
            public void onPlay() {
                emit("media", "tap", System.currentTimeMillis());
            }

            @Override
            public void onPause() {
                emit("media", "tap", System.currentTimeMillis());
            }
        });
        mediaSession.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0, 1f)
                .build()
        );
        mediaSession.setActive(true);
        claimMediaButton();
    }

    private static boolean isPlayPause(int code) {
        return code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_HEADSETHOOK
            || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE;
    }

    /** Android gives the button to whichever app played sound last: play a moment of silence. */
    private void claimMediaButton() {
        try {
            int rate = 8000;
            short[] silence = new short[rate / 5];
            final AudioTrack track = new AudioTrack(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
                new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
                silence.length * 2,
                AudioTrack.MODE_STATIC,
                AudioManager.AUDIO_SESSION_ID_GENERATE
            );
            track.write(silence, 0, silence.length);
            track.play();
            main.postDelayed(track::release, 1000);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not claim the media button", e);
        }
    }

    private void stopMediaSession() {
        if (mediaSession == null) return;
        mediaSession.setActive(false);
        mediaSession.release();
        mediaSession = null;
    }

    // ---- lifecycle ------------------------------------------------------------------------------

    private void emit(String source, String action, long at) {
        JSObject data = new JSObject();
        data.put("source", source);
        data.put("action", action);
        data.put("at", at);
        data.put("appVisible", visible);
        notifyListeners("trigger", data);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        visible = true;
    }

    @Override
    protected void handleOnPause() {
        // the key-up of a held volume button never arrives once another window is in front
        releaseVolume();
        visible = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        NotificationManagerCompat.from(getContext()).cancel(NOTIFICATION_ID);
        stopMediaSession();
        if (receiver != null) {
            getContext().unregisterReceiver(receiver);
            receiver = null;
        }
        super.handleOnDestroy();
    }
}
