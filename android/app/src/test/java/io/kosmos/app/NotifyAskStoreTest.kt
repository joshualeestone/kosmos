package io.kosmos.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.push.NotifyAskStore
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#10105: the person's answer to the notification ask outlives the screen and the process, as the iPhone's does. */
@RunWith(RobolectricTestRunner::class)
class NotifyAskStoreTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()

    @Test fun aFreshInstallHasNeitherBeenAskedNorSaidNotNow() {
        val store = NotifyAskStore(ctx)
        assertFalse(store.asked)
        assertFalse(store.dismissed)
    }

    @Test fun askedIsKeptForTheNextLaunchAndLeavesNotNowAlone() {
        NotifyAskStore(ctx).markAsked()
        val next = NotifyAskStore(ctx)
        assertTrue(next.asked)
        assertFalse(next.dismissed)
    }

    @Test fun askedCanBeClearedAndNotNowIsLeftAlone() {
        NotifyAskStore(ctx).apply { markAsked(); markDismissed(); clearAsked() }
        val next = NotifyAskStore(ctx)
        assertFalse(next.asked)
        assertTrue(next.dismissed)
    }

    @Test fun notNowIsKeptForTheNextLaunchAndLeavesAskedAlone() {
        NotifyAskStore(ctx).markDismissed()
        val next = NotifyAskStore(ctx)
        assertTrue(next.dismissed)
        assertFalse(next.asked)
    }
}
