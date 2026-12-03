package io.kosmos.app.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * kosmos#8046 native push: FCM's entry point. The coordinator sends data-only messages (kosmos-relay fcm.rs), so this
 * runs for every notice, foreground or background, and the app draws the notification itself: its own icon and a tap
 * into the app. A new token is registered with the session at once.
 */
class KosmosMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        FirebasePush.registerAsync(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        handle(message.data)
    }

    /** Separate from the Firebase type so the tests can drive it with a plain map. */
    fun handle(data: Map<String, String>): Boolean {
        val notice = PushLogic.notice(data) ?: return false
        return PushNotices.show(this, notice)
    }
}
