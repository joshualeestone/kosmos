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

    /** kosmos#11319: the Open my Kosmos button is `a.addr.open`, gold with --accent-ink words. */
    @Test fun theLinkColourLeavesTheOpenButtonItsOwn() {
        val links = Regex("""(?m)^\s*(a\b[^{]*)\{([^}]*)\}""").findAll(SignInTheme.css).toList()
        assertTrue("CONTROL: links are still recoloured", links.any { "color: #8a6410" in it.groupValues[2] })
        assertTrue("and never the button", links.all { it.groupValues[1].trim() == "a:not(.addr)" })
        fun lum(hex: String) = listOf(0.2126, 0.7152, 0.0722).zip(hex.chunked(2)).sumOf { (w, c) ->
            val x = c.toInt(16) / 255.0
            w * (if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4))
        }
        fun colour(name: String) = Regex("--$name: #([0-9a-f]{6});").find(SignInTheme.css)!!.groupValues[1]
        fun contrast(a: String, b: String) = (maxOf(lum(a), lum(b)) + 0.05) / (minOf(lum(a), lum(b)) + 0.05)
        assertTrue("CONTROL: the brown it had is too faint", contrast("8a6410", colour("accent")) < 3.0)
        assertTrue("the button's words on its gold", contrast(colour("accent-ink"), colour("accent")) >= 4.5)
    }
}
