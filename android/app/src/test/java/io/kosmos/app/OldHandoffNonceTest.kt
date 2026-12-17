package io.kosmos.app

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

/** kosmos#11310: what the old "Open my Kosmos" hand-off left behind on a phone, and that nothing answers its link. */
@RunWith(RobolectricTestRunner::class)
class OldHandoffNonceTest {
    private val app = ApplicationProvider.getApplicationContext<Application>()
    private val prefs = app.getSharedPreferences(OldHandoffNonce.PREFS, Context.MODE_PRIVATE)

    @Test fun startingTheAppDropsTheOldCodeAndNothingElse() {
        prefs.edit().putString("handoffNonce", "0123456789abcdef0123456789abcdef").putString("other", "kept").commit()
        Robolectric.buildActivity(MainActivity::class.java).create()
        assertFalse(prefs.contains("handoffNonce"))
        assertEquals("kept", prefs.getString("other", null))
    }

    @Test fun nothingInTheAppAnswersTheOldLink() {
        fun answers(i: Intent) = app.packageManager.queryIntentActivities(i.setPackage(app.packageName), 0)
        assertTrue(answers(Intent(Intent.ACTION_VIEW, Uri.parse("kosmos-open://open"))).isEmpty())
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        assertTrue("the control: the app's launcher is found this way", answers(launcher).isNotEmpty())
    }
}
