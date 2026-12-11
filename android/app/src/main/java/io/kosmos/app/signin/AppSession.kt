package io.kosmos.app.signin

import android.content.Context
import android.util.Log
import android.webkit.CookieManager
import io.kosmos.app.chat.ChatDrafts
import io.kosmos.app.chat.ChatFileStore
import io.kosmos.app.chat.ChatPollers
import io.kosmos.app.push.FirebasePush
import io.kosmos.app.shell.PageBridge

/**
 * kosmos#10662 (signout-8046): what the app does when a Kosmos+ page says the session changed, the port of the iPhone's
 * PushNotificationManager.take (ContentView's signedOut and onAbandoned paths). The page says it through the page bridge
 * (bridge-8046) on its Sign out, on a 401 (the session ended elsewhere) and on Delete account alike: each sends a null
 * token, which is a sign-out here.
 *
 * A sign-out of a session the app holds: push is stopped for it (unregistered, then the token deleted), the saved session
 * is cleared, everything kept for that account on this phone goes (chats, drafts, fetched files, the Macs' cookies), and
 * the session is remembered as forgotten for this launch, so the next board page's start script removes any copy the page
 * kept and the page can never hand it back. A sign-out with nothing held does nothing.
 *
 * A sign-in from the page as another account: kept as the native sign-in keeps one (the account's things go first).
 * Push is not stopped for the old account: FirebasePush.start registers this phone's token for the new session, and
 * Kosmos+ keys a push token on the token itself (kosmos-relay db.rs upsert_fcm_token, ON CONFLICT (token)), so the
 * token moves to the new account rather than staying with both (measured at relay origin/main, iteration 3 review).
 * The same session again does nothing; a forgotten one is refused.
 *
 * [store], [stopPush] and [clearKept] are passed in so the JVM test sees each step (AppSessionTest).
 */
class AppSession(
    private val store: SessionStore,
    private val stopPush: (String?) -> Unit,
    private val clearKept: () -> Unit,
    private val log: (String) -> Unit = { Log.i(TAG, it) },
) {
    /** The new session to hold after [message], given the one [held] now (the same one when nothing changes). */
    fun take(message: PageBridge.Message, held: String?): String? = when (message) {
        PageBridge.Message.SignedOut -> {
            if (held == null) {
                null
            } else {
                // Push first, while the session can still name the token to Kosmos+ (FirebasePush.stop).
                stopPush(held)
                store.clear()
                clearKept()
                forget(held)
                log("signed out by the page")
                null
            }
        }
        is PageBridge.Message.SignedIn -> when {
            message.token in forgotten -> { log("a session signed out earlier was refused"); held }
            message.token == held -> held
            else -> {
                clearKept()
                runCatching { store.save(message.token) }.onFailure { log("the session could not be kept: ${it.javaClass.simpleName}") }
                log("signed in by the page")
                message.token
            }
        }
    }

    companion object {
        private const val TAG = "KosmosSession"

        private val forgottenList = mutableListOf<String>()
        /** Sessions signed out this launch, for the board's start script (BoardScripts.startScripts forget). Main thread. */
        val forgotten: List<String> get() = forgottenList.toList()
        internal fun forget(token: String) { if (token !in forgottenList) forgottenList.add(token) }
        internal fun resetForTest() = forgottenList.clear()

        /** The app's own: the sealed store, Firebase, and every per-account thing kept on this phone. */
        fun forApp(context: Context): AppSession {
            val ctx = context.applicationContext
            return AppSession(
                store = KeystoreSessionStore(ctx),
                stopPush = { FirebasePush.stop(ctx, it) },
                clearKept = {
                    ChatPollers.clear()
                    ChatDrafts.clear()
                    ChatFileStore.forgetAll(ctx)
                    runCatching { CookieManager.getInstance().removeAllCookies(null) }
                },
            )
        }
    }
}
