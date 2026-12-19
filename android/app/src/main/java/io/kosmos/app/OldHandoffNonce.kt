package io.kosmos.app

import android.content.Context

/**
 * kosmos#11310: the browser-based app (before #8046) kept a code here for its "Open my Kosmos" hand-off. Nothing reads
 * it now, so a phone upgraded from that app drops it at start.
 */
internal object OldHandoffNonce {
    const val PREFS = "kosmos"
    const val KEY = "handoffNonce"

    fun forget(context: Context) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.contains(KEY)) prefs.edit().remove(KEY).apply()
    }
}
