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

        assertTrue("the tap must be immutable: no app can rewrite where it goes", shadowOf(n.contentIntent).isImmutable)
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
        // Configured exactly when the build carries all four settings (KOSMOS_FIREBASE_CONFIG), whichever build this is.
        val all = listOf(
            BuildConfig.FIREBASE_APP_ID, BuildConfig.FIREBASE_API_KEY,
            BuildConfig.FIREBASE_PROJECT_ID, BuildConfig.FIREBASE_SENDER_ID,
        ).all { it.isNotBlank() }
        assertEquals(all, FirebasePush.configured())
    }

    /** MainActivity is exported: what it opens from a start is the tap's page only after the same check, never raw. */
    @Test fun aStartOpensOnlyACheckedPage() {
        val host = ctx.getString(R.string.hostName)
        val domain = host.substringAfter('.')
        val mac = "studio.$domain"
        val tapped = PushNotices.tapIntent(ctx, notice.copy(address = mac))
        assertEquals("https://$mac/?tab=detail&agent=mona", PushNotices.openUrl(tapped, host))
        val hostile = android.content.Intent(ctx, MainActivity::class.java)
            .putExtra(PushNotices.EXTRA_ADDRESS, "evil.example.com")
            .putExtra(PushNotices.EXTRA_SESSION, "mona")
        assertNull(PushNotices.openUrl(hostile, host))
        assertNull(PushNotices.openUrl(hostile.putExtra(PushNotices.EXTRA_ADDRESS, host), host)) // the coordinator itself
        assertNull(PushNotices.openUrl(android.content.Intent(ctx, MainActivity::class.java), host)) // a launcher start
        assertNull(PushNotices.openUrl(null, host))
    }

    /** A tap is an event: each later tap loads, even to the same page; the tap the board opened on does not reload. */
    @Test fun eachTapLoadsExceptTheOneTheBoardOpenedOn() {
        val first = PushTap("https://studio.kosmosplus.com/", 1)
        assertFalse(first.loadsOver(firstSeq = 1))
        assertTrue(first.copy(seq = 2).loadsOver(firstSeq = 1)) // the same page tapped again
        assertTrue(first.loadsOver(firstSeq = null)) // the board opened on the launcher's page
    }
}
