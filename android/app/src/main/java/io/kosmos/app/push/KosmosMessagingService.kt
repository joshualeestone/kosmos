package io.kosmos.app.push

import com.google.firebase.messaging.FirebaseMessagingService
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

    /** The data message's notice, drawn by the app. False when it has no title or notifications are off. */
    fun handle(data: Map<String, String>): Boolean {
        val notice = PushLogic.notice(data) ?: return false
        return PushNotices.show(this, notice)
    }
}
