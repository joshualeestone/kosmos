package io.kosmos.app.push

import android.content.Context

/**
 * kosmos#10105: what the app remembers about the notification ask (PushLogic.offersAsk), kept across launches as the
 * iPhone keeps askDismissed (PushNotificationManager): [asked] once Android's box was shown and answered
 * (PushLogic.tapAllow marks it just before the box and PushLogic.afterAnswer clears it when the box settled nothing;
 * a tap that only opens the settings marks nothing), [dismissed] once the person pressed Not now. [asked] hides the
 * ask until afterAnswer clears it, [dismissed] for good; Android's settings still turn notifications on. Only the
 * person's answer is kept here, never whether notifications are allowed: that is read from Android each time, so a
 * change made in settings is seen.
 */
class NotifyAskStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    val asked: Boolean get() = prefs.getBoolean(KEY_ASKED, false)
    val dismissed: Boolean get() = prefs.getBoolean(KEY_DISMISSED, false)

    fun markAsked() = prefs.edit().putBoolean(KEY_ASKED, true).apply()
    fun markDismissed() = prefs.edit().putBoolean(KEY_DISMISSED, true).apply()

    /** Android's box settled nothing (PushLogic.afterAnswer): the ask is offered again until notices are on. */
    fun clearAsked() = prefs.edit().remove(KEY_ASKED).apply()

    private companion object {
        const val PREFS = "io.kosmos.app.push.notifyask"
        const val KEY_ASKED = "asked"
        const val KEY_DISMISSED = "dismissed"
    }
}
