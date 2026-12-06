package io.kosmos.app.push

import android.content.Context

/**
 * kosmos#10105: what the app remembers about the notification ask (PushLogic.offersAsk), kept across launches as the
 * iPhone keeps askDismissed (PushNotificationManager): [asked] once Turn on notifications led to Android's box
 * (PushLogic.tapAllow marks it just before the box; a tap that only opens the settings does not), [dismissed] once the
 * person pressed Not now. Either one hides the ask for good; Android's settings still turn notifications on. Only the
 * person's answer is kept here, never whether notifications are allowed: that is read from Android each time, so a
 * change made in settings is seen.
 */
class NotifyAskStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    val asked: Boolean get() = prefs.getBoolean(KEY_ASKED, false)
    val dismissed: Boolean get() = prefs.getBoolean(KEY_DISMISSED, false)

    fun markAsked() = prefs.edit().putBoolean(KEY_ASKED, true).apply()
    fun markDismissed() = prefs.edit().putBoolean(KEY_DISMISSED, true).apply()

    private companion object {
        const val PREFS = "io.kosmos.app.push.notifyask"
        const val KEY_ASKED = "asked"
        const val KEY_DISMISSED = "dismissed"
    }
}
