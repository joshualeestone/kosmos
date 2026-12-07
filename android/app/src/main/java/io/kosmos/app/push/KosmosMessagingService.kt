package io.kosmos.app.push

import com.google.firebase.messaging.FirebaseMessagingService
import io.kosmos.app.signin.KeystoreSessionStore
import com.google.firebase.messaging.RemoteMessage

/**
 * kosmos#8046 native push: FCM's entry point. The coordinator sends data-only messages (kosmos-relay fcm.rs), so this
 * runs for every notice, foreground or background, and the app draws the notification itself: its own icon and a tap
 * into the app. A new token is registered with the session at once.
 */
class KosmosMessagingService : FirebaseMessagingService() {
    // The build writes the settings Firebase's start-up provider reads, so in a configured build the default app
    // already exists here; this is the fallback if it does not (FirebasePush finds an existing app by name).
    override fun onCreate() {
        FirebasePush.ensureApp(this)
        super.onCreate()
    }

    override fun onNewToken(token: String) {
        FirebasePush.registerAsync(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        handle(message.data)
    }

    /**
     * The data message's notice, drawn by the app. False when it has no title, notifications are off, or this phone
     * holds no session: after a sign-out the token can still be live, and its account's words must not show. False too
     * for the chat on screen's own news (kosmos#8046 slice F, [PushLogic.shows]).
     */
    fun handle(
        data: Map<String, String>,
        open: () -> PushLogic.OpenChat? = { PushNotices.chatOnScreen },
        signedIn: () -> Boolean = { runCatching { KeystoreSessionStore(this).load() }.getOrNull() != null },
    ): Boolean {
        if (!signedIn()) return false
        val notice = PushLogic.notice(data) ?: return false
        if (!PushLogic.shows(notice, open())) return false
        return PushNotices.show(this, notice)
    }
}
