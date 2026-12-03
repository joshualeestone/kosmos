package io.kosmos.app

import android.content.Context

/**
 * kosmos#8046 native push: the value that ties a start of MainActivity to a notification this app posted. MainActivity
 * is exported (it is the launcher), so any installed app can start it with a push's extras and a real Mac's address. A
 * notice's tap carries this value, which lives only in the app's private preferences, and a start without it opens
 * nothing. The same idea, and the same random value and comparison, as HandoffNonce for OpenAddressActivity (#2854).
 */
object PushTapProof {
    private const val PREFS = "kosmos_push"
    private const val KEY = "tap_proof"

    /** This install's proof, made on first use. */
    @Synchronized
    fun get(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs.getString(KEY, null)?.let { if (HandoffNonce.matches(it, it)) return it }
        val fresh = HandoffNonce.fresh()
        prefs.edit().putString(KEY, fresh).commit()
        return fresh
    }

    /** Whether [given] is this install's proof; constant time. */
    fun matches(context: Context, given: String?): Boolean = HandoffNonce.matches(get(context), given)
}
