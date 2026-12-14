package io.kosmos.app

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.provider.Settings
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

    /** The settings page for the app's notification switch: its own page from API 26, else its details page. */
    @Test fun theNotificationSettingsOpenTheRightPageAndFallBack() {
        val started = mutableListOf<Intent>()
        assertTrue(PushNotices.openSettings(ctx, sdkInt = 36) { started += it })
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, started.single().action)
        assertEquals(ctx.packageName, started.single().getStringExtra(Settings.EXTRA_APP_PACKAGE))
        assertEquals("the extras some Android 8 builds read", ctx.packageName, started.single().getStringExtra("app_package"))
        assertEquals(ctx.applicationInfo.uid, started.single().getIntExtra("app_uid", -1))

        started.clear()
        assertTrue("API 25 has no app notification page", PushNotices.openSettings(ctx, sdkInt = 25) { started += it })
        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, started.single().action)
        assertEquals("package:" + ctx.packageName, started.single().dataString)

        started.clear()
        val fellBack = PushNotices.openSettings(ctx, sdkInt = 36) {
            started += it
            if (it.action == Settings.ACTION_APP_NOTIFICATION_SETTINGS) throw android.content.ActivityNotFoundException()
        }
        assertTrue(fellBack)
        assertEquals(listOf(Settings.ACTION_APP_NOTIFICATION_SETTINGS, Settings.ACTION_APPLICATION_DETAILS_SETTINGS), started.map { it.action })

        assertFalse("nothing opened", PushNotices.openSettings(ctx, sdkInt = 36) { throw android.content.ActivityNotFoundException() })
        assertFalse("nothing opened below 26", PushNotices.openSettings(ctx, sdkInt = 25) { throw android.content.ActivityNotFoundException() })
    }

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
    }

    /**
     * MainActivity is exported, so any app can start it with a push's extras and a REAL Mac's address: only this app's
     * own tap (it carries this install's proof) opens a page, and a start from Recents (an old tap replayed) does not.
     */
    @Test fun onlyThisAppsOwnTapOpensAPage() {
        val host = ctx.getString(R.string.hostName)
        val mac = "studio." + host.substringAfter('.')
        val tapped = PushNotices.tapIntent(ctx, notice.copy(address = mac))
        assertEquals("https://$host/?open=$mac&agent=mona", PushNotices.openUrl(ctx, tapped, host))

        val forged = android.content.Intent(ctx, MainActivity::class.java)
            .putExtra(PushNotices.EXTRA_ADDRESS, mac)
            .putExtra(PushNotices.EXTRA_SESSION, "mona")
        assertNull("a valid Mac host with no proof", PushNotices.openUrl(ctx, forged, host))
        assertNull(
            "a wrong proof",
            PushNotices.openUrl(ctx, android.content.Intent(forged).putExtra(PushNotices.EXTRA_PROOF, "0".repeat(32)), host),
        )
        val replayed = android.content.Intent(tapped).addFlags(android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)
        assertNull("a tap replayed from Recents", PushNotices.openUrl(ctx, replayed, host))
        val offDomain = android.content.Intent(tapped).putExtra(PushNotices.EXTRA_ADDRESS, "evil.example.com")
        assertNull("the proof does not widen the host rule", PushNotices.openUrl(ctx, offDomain, host))
        assertNull(PushNotices.openUrl(ctx, android.content.Intent(ctx, MainActivity::class.java), host)) // launcher
        assertNull(PushNotices.openUrl(ctx, null, host))
    }

    @Test fun theProofIsStableForThisInstall() {
        assertEquals(PushTapProof.get(ctx), PushTapProof.get(ctx))
        assertTrue(PushTapProof.matches(ctx, PushTapProof.get(ctx)))
        assertFalse(PushTapProof.matches(ctx, null))
    }

    /** The service's own path, data map to posted notice, and a map with no title posts nothing. */
    @Test fun theServiceTurnsADataMessageIntoTheAppsNotice() {
        val service = org.robolectric.Robolectric.buildService(io.kosmos.app.push.KosmosMessagingService::class.java).create().get()
        val ev = mapOf("title" to "Mona needs you", "body" to "on Inside Out", "id" to "ev-9")
        assertFalse(service.handle(mapOf("address" to "studio.kosmosplus.com")) { true })
        assertFalse("signed out: the account's words do not show", service.handle(ev) { false })
        assertEquals(0, shadowOf(nm).allNotifications.size)
        assertTrue(service.handle(ev) { true })
        // kosmos#8046 slice F: the chat on screen's own needs-you is not drawn; another chat's is.
        // Its own id, so a notice drawn would be a second one, not the first replaced.
        val needs = ev + mapOf("kind" to "needs_you", "session" to "mona", "address" to "studio.kosmosplus.com", "id" to "ev-10")
        assertFalse(service.handle(needs, { PushLogic.OpenChat("studio.kosmosplus.com", "mona") }) { true })
        assertEquals("nothing drawn for the chat on screen", 1, shadowOf(nm).allNotifications.size)
        assertTrue(service.handle(needs, { PushLogic.OpenChat("studio.kosmosplus.com", "dana") }) { true })
        assertEquals(2, shadowOf(nm).allNotifications.size)
        assertEquals("Mona needs you", shadowOf(shadowOf(nm).allNotifications[0]).contentTitle.toString())
    }

    /** A tap is an event: each later tap loads, even to the same page; the tap the board opened on does not reload. */
    @Test fun eachTapLoadsExceptTheOneTheBoardOpenedOn() {
        val first = PushTap("https://studio.kosmosplus.com/", 1)
        assertFalse(first.loadsOver(firstSeq = 1))
        assertTrue(first.copy(seq = 2).loadsOver(firstSeq = 1)) // the same page tapped again
        assertTrue(first.loadsOver(firstSeq = null)) // the board opened on the launcher's page
    }

    /** A tap that came while signed out never opens, before or after the sign-in; a tap after it does. */
    @Test fun aTapFromWhileSignedOutIsDropped() {
        val tap = PushTap("https://studio.kosmosplus.com/", 2)
        assertNull(PushTap.forBoard(tap, signedIn = false, signedOutThrough = 0))
        assertNull(PushTap.forBoard(tap, signedIn = true, signedOutThrough = 2))
        assertEquals(tap, PushTap.forBoard(tap, signedIn = true, signedOutThrough = 1))
        assertEquals(tap, PushTap.forBoard(tap, signedIn = true, signedOutThrough = 0)) // signed in all along
    }
}
