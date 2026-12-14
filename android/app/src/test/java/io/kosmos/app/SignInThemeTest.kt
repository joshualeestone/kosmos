package io.kosmos.app

import io.kosmos.app.shell.SignInTheme
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 (shell-to-main review, iteration 2): the sign-in re-skin goes only on the coordinator's own pages. */
class SignInThemeTest {
    private val o = "https://login.kosmosplus.com"

    @Test fun onlyTheCoordinatorsOwnPages() {
        assertTrue(SignInTheme.appliesTo("https://login.kosmosplus.com/", o))
        assertTrue(SignInTheme.appliesTo("https://login.kosmosplus.com/account?x=1", o))
        assertTrue(SignInTheme.appliesTo("https://login.kosmosplus.com", o))
        assertFalse("a Mac's board", SignInTheme.appliesTo("https://studio.kosmosplus.com/", o))
        assertFalse("a lookalike host", SignInTheme.appliesTo("https://login.kosmosplus.com.evil.example/", o))
        assertFalse("not https", SignInTheme.appliesTo("http://login.kosmosplus.com/", o))
        assertFalse(SignInTheme.appliesTo(null, o))
    }
}
