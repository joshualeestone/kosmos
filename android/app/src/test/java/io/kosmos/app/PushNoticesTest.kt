package io.kosmos.app

import android.app.NotificationManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.push.FirebasePush
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#8046 native push: a notice is posted as the app's own notification (#4140 measured the TWA path wearing
 * Chrome's icon and tapping into Chrome), and its tap opens MainActivity with the push's address and session.
 */
@RunWith(RobolectricTestRunner::class)
class PushNoticesTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private val nm = ctx.getSystemService(NotificationManager::class.java)
    private val notice = PushLogic.Notice("Mona needs you", "on Inside Out", "studio.kosmosplus.com", "mona", "ev-1")

    @Test fun aNoticeIsTheAppsOwnNotificationWithATapIntoTheApp() {
        assertTrue(PushNotices.show(ctx, notice))
        val posted = shadowOf(nm).allNotifications
        assertEquals(1, posted.size)
        val n = posted[0]
        assertEquals(R.drawable.ic_notification, n.smallIcon.resId)
        assertEquals(PushNotices.CHANNEL_ID, n.channelId)
        assertNotNull(nm.getNotificationChannel(PushNotices.CHANNEL_ID))
        assertEquals("Mona needs you", shadowOf(n).contentTitle.toString())
        assertEquals("on Inside Out", shadowOf(n).contentText.toString())

        val tap = shadowOf(n.contentIntent).savedIntent
        assertEquals(MainActivity::class.java.name, tap.component!!.className)
        assertEquals("studio.kosmosplus.com", tap.getStringExtra(PushNotices.EXTRA_ADDRESS))
        assertEquals("mona", tap.getStringExtra(PushNotices.EXTRA_SESSION))
    }

    @Test fun theSameEventReplacesItsNotification() {
        PushNotices.show(ctx, notice)
        PushNotices.show(ctx, notice.copy(title = "Mona still needs you"))
        assertEquals(1, shadowOf(nm).allNotifications.size)
        // Control: a different event is a second notification, so the 1 above is replacement, not a lost post.
        PushNotices.show(ctx, notice.copy(id = "ev-2"))
        assertEquals(2, shadowOf(nm).allNotifications.size)
    }

    @Test fun nothingIsPostedWhenNotificationsAreOff() {
        shadowOf(nm).setNotificationsEnabled(false)
        assertFalse(PushNotices.show(ctx, notice))
        assertEquals(0, shadowOf(nm).allNotifications.size)
    }

    @Test fun aBuildWithoutFirebaseSettingsHasNoPush() {
        assertNull(FirebasePush.options("", "", "", ""))
        assertNull(FirebasePush.options("1:2:android:3", "key", "kosmos-play", "")) // partial is off, not half-on
        assertNotNull(FirebasePush.options("1:2:android:3", "key", "kosmos-play", "61555512457"))
        // The build under test carries no settings (no KOSMOS_FIREBASE_CONFIG), so FCM is never started.
        assertFalse(FirebasePush.configured())
    }
}
