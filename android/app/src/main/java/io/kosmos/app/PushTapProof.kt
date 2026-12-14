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

    @Volatile private var cached: String? = null

    /** This install's proof, made on first use and then kept in memory. */
    @Synchronized
    fun get(context: Context): String {
        cached?.let { return it }
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val kept = prefs.getString(KEY, null)?.takeIf { HandoffNonce.matches(it, it) }
        // commit, once per install: a cold FCM process killed before an apply landed would post a tap the next
        // process cannot match.
        val proof = kept ?: HandoffNonce.fresh().also { prefs.edit().putString(KEY, it).commit() }
        cached = proof
        return proof
    }

    /** Whether [given] is this install's proof; constant time. */
    fun matches(context: Context, given: String?): Boolean = HandoffNonce.matches(get(context), given)
}
