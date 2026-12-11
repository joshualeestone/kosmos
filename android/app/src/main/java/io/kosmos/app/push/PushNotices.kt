package io.kosmos.app.push

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.kosmos.app.MainActivity
import io.kosmos.app.PushTapProof
import io.kosmos.app.R

/**
 * kosmos#8046 native push: shows a coordinator notice as the app's own notification, with the Kosmos small icon and a
 * tap that opens the app (not Chrome, the two faults #4140 measured on the TWA path). The tap carries the push's raw
 * address and session and this install's [PushTapProof]; [openUrl] checks all three before anything opens.
 */
object PushNotices {
    /**
     * kosmos#8046 slice F: the native chat showing with the app in front, or null (PushNotificationManager.chatOnScreen).
     * Written on the main thread by the chat ([io.kosmos.app.chat.ChatOnScreen]), read on FCM's thread by the service.
     */
    @Volatile var chatOnScreen: PushLogic.OpenChat? = null

    const val CHANNEL_ID = "kosmos-notices"
    const val EXTRA_ADDRESS = "io.kosmos.app.push.ADDRESS"
    const val EXTRA_SESSION = "io.kosmos.app.push.SESSION"
    const val EXTRA_PROOF = "io.kosmos.app.push.PROOF"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, context.getString(R.string.pushChannelName), NotificationManager.IMPORTANCE_HIGH),
        )
    }

    /** The intent a tap starts: MainActivity, brought forward, with the push's address and session. */
    fun tapIntent(context: Context, notice: PushLogic.Notice): Intent =
        Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            notice.address?.let { putExtra(EXTRA_ADDRESS, it) }
            notice.session?.let { putExtra(EXTRA_SESSION, it) }
            putExtra(EXTRA_PROOF, PushTapProof.get(context))
        }

    /**
     * The page a started MainActivity should open, or null to open as from the launcher. MainActivity is exported, so
     * any app can start it with any extras and a real Mac's address: only an intent carrying this install's
     * [PushTapProof] (one [tapIntent] made) opens anything, and then only through the front door to a page [PushLogic.boardUrl] allows ([PushLogic.frontDoorUrl]). A start
     * from Recents replays the intent the task began with, an old tap, so it opens nothing either.
     */
    fun openUrl(context: Context, intent: Intent?, coordinatorHost: String): String? {
        if (intent == null) return null
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
        if (!PushTapProof.matches(context, intent.getStringExtra(EXTRA_PROOF))) return null
        return PushLogic.frontDoorUrl(intent.getStringExtra(EXTRA_ADDRESS), intent.getStringExtra(EXTRA_SESSION), coordinatorHost)
    }

    /**
     * Opens the app's notification settings: from API 26 its notification page, where the switch is
     * (PushLogic.settingsPage); below that, or when that page cannot open, its App info page, one tap from the switch.
     * [start] is the activity start, a parameter so the choice is unit-tested. False when no page opened. The default
     * start sets no FLAG_ACTIVITY_NEW_TASK, so [context] should be an Activity (AgentsHost passes the one it finds).
     */
    @SuppressLint("InlinedApi") // ACTION_APP_NOTIFICATION_SETTINGS (API 26) is used only when settingsPage picks it
    fun openSettings(
        context: Context,
        sdkInt: Int = Build.VERSION.SDK_INT,
        start: (Intent) -> Unit = context::startActivity,
    ): Boolean {
        fun open(intent: Intent) = runCatching { start(intent) }.isSuccess
        val pkg = context.packageName
        // app_package and app_uid as well: some Android 8 builds' settings read those instead of EXTRA_APP_PACKAGE.
        val notifications = PushLogic.settingsPage(sdkInt) == PushLogic.SettingsPage.APP_NOTIFICATIONS &&
            open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                .putExtra("app_package", pkg).putExtra("app_uid", context.applicationInfo.uid))
        return notifications ||
            open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null)))
    }

    /** A stable id per coordinator event, so a repeat of the same event replaces its notification. */
    fun notificationId(notice: PushLogic.Notice): Int = (notice.id ?: (notice.title + "\n" + notice.body.orEmpty())).hashCode()

    /** Post [notice]. False when notifications are off for the app (Android 13+ permission or the person's setting). */
    fun show(context: Context, notice: PushLogic.Notice): Boolean {
        val nmc = NotificationManagerCompat.from(context)
        if (!nmc.areNotificationsEnabled()) return false
        ensureChannel(context)
        val id = notificationId(notice)
        val tap = PendingIntent.getActivity(
            context, id, tapIntent(context, notice),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(notice.title)
            .apply { notice.body?.let { setContentText(it).setStyle(NotificationCompat.BigTextStyle().bigText(it)) } }
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build()
        return runCatching { nmc.notify(id, n) }.isSuccess
    }
}
