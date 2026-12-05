package io.kosmos.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.TextSizeLogic
import io.kosmos.app.shell.loadStep
import io.kosmos.app.shell.saveStep
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#8046 text size: the chosen step is kept on this phone, and a bad saved value never crashes the launch. */
@RunWith(RobolectricTestRunner::class)
class TextSizeStoreTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private val prefs get() = ctx.getSharedPreferences("io.kosmos.app.settings", Context.MODE_PRIVATE)

    @Before fun clean() { prefs.edit().clear().commit() }

    @Test fun nothingSavedIsTheDefault() = assertEquals(TextSizeLogic.defaultStep, loadStep(ctx))

    @Test fun aSavedStepComesBack() {
        for (s in 0..4) { saveStep(ctx, s); assertEquals(s, loadStep(ctx)) }
    }

    @Test fun aBadSavedValueIsTheDefault() {
        prefs.edit().putInt(TextSizeLogic.storeKey, 9).commit()
        assertEquals("out of range", TextSizeLogic.defaultStep, loadStep(ctx))
        prefs.edit().putString(TextSizeLogic.storeKey, "3").commit()
        assertEquals("another type throws in getInt; it must not crash", TextSizeLogic.defaultStep, loadStep(ctx))
    }
}
