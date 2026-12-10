package io.kosmos.app

import android.app.NotificationManager
import io.kosmos.app.push.KosmosMessagingService
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#8046 (shell-to-main review, round 8): the messaging service's gate. A phone with no session shows nothing,
 * whatever arrives (after a sign-out the token can still be live); the same notice with a session shows (the control).
 */
@RunWith(RobolectricTestRunner::class)
class KosmosMessagingServiceTest {
    private val data = mapOf("title" to "Dana needs you", "body" to "on a project", "address" to "studio.kosmosplus.com",
        "session" to "dana", "id" to "ev-1")

    @Test fun aSignedOutPhoneShowsNothingAndASignedInOneShowsTheNotice() {
        val service = Robolectric.buildService(KosmosMessagingService::class.java).create().get()
        val nm = service.getSystemService(NotificationManager::class.java)
        assertFalse(service.handle(data, open = { null }, signedIn = { false }))
        assertEquals(0, shadowOf(nm).allNotifications.size)
        assertTrue(service.handle(data, open = { null }, signedIn = { true }))
        assertEquals(1, shadowOf(nm).allNotifications.size)
    }

    @Test fun aNoticeWithNoTitleShowsNothing() {
        val service = Robolectric.buildService(KosmosMessagingService::class.java).create().get()
        assertFalse(service.handle(mapOf("body" to "x"), open = { null }, signedIn = { true }))
    }
}
