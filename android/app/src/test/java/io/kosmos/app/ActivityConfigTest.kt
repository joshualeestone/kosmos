package io.kosmos.app

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/**
 * kosmos#11678: which changes MainActivity handles in place, read from the manifest. A rotation, a size change or a
 * light/dark switch (uiMode) is handled in place, so the board WebView keeps its page (the Kosmos+ page's address step,
 * a board page) and the words typed there; NightBarsTest holds the bars set again on a switch. A text-size (fontScale)
 * or display-size (density) change and a language change (locale) are left to Android as before. The debug fixtures
 * that draw the app's screens in its theme must handle the same changes, so a rotation through them is what a rotation
 * in the app is.
 * TextSizeGalleryActivity is left out: it draws in a platform theme, only to look at layouts at a large text size.
 */
class ActivityConfigTest {
    private fun app(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            listOf(dir, File(dir, "android/app")).firstOrNull { File(it, MAIN).isFile }?.let { return it }
            dir = dir.parentFile
        }
        error("no $MAIN above ${System.getProperty("user.dir")}")
    }

    private fun activities(xml: File): List<Element> {
        val doc = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(xml)
        val all = doc.getElementsByTagName("activity")
        return (0 until all.length).map { all.item(it) as Element }
    }

    /** The configChanges of the activity named [name], split on '|'; empty when it declares none. */
    private fun configChanges(xml: File, name: String): Set<String> {
        val hits = activities(xml).filter { it.getAttributeNS(ANDROID, "name") == name }
        assertEquals("exactly one $name in ${xml.path}", 1, hits.size)
        val raw = hits[0].getAttributeNS(ANDROID, "configChanges")
        return raw.split('|').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    }

    @Test fun aRotationAndAThemeChangeAreHandledInPlace() {
        assertEquals(IN_PLACE, configChanges(File(app(), MAIN), "io.kosmos.app.MainActivity"))
    }

    /** Every debug activity in the app's theme, read from the manifest, so a new fixture is held to it too. */
    @Test fun theFixturesTakeTheSameChangesInPlace() {
        val debug = File(app(), DEBUG)
        val themed = activities(debug).filter { it.getAttributeNS(ANDROID, "theme") == "@style/KosmosLauncherTheme" }
            .map { it.getAttributeNS(ANDROID, "name") }
        assertTrue("the known fixtures are among them: $themed", themed.containsAll(FIXTURES))
        for (fixture in themed) assertEquals(fixture, IN_PLACE, configChanges(debug, fixture))
    }

    /**
     * Each of those fixtures sets the bars again on a change, as MainActivity does (the call it is checked against), so
     * a light/dark switch in a fixture shows what it shows in the app. A check of the source text, not a run: the
     * fixtures are debug screens, and NightBarsTest runs the call through MainActivity.
     */
    @Test fun theFixturesSetTheBarsAgainAsTheAppDoes() {
        val call = "NightBars.follow(this, newConfig)"
        val main = File(app(), "src/main/java/io/kosmos/app/MainActivity.kt").readText()
        assertTrue("the control: MainActivity makes the call", main.contains(call))
        val debug = File(app(), DEBUG)
        val themed = activities(debug).filter { it.getAttributeNS(ANDROID, "theme") == "@style/KosmosLauncherTheme" }
            .map { it.getAttributeNS(ANDROID, "name") }
        assertTrue("the known fixtures are among them: $themed", themed.containsAll(FIXTURES))
        for (fixture in themed) {
            val src = File(app(), "src/debug/java/" + fixture.replace('.', '/') + ".kt")
            assertTrue("$fixture's source at ${src.path}", src.isFile)
            val code = src.readLines().filterNot { it.trim().let { l -> l.startsWith("//") || l.startsWith("*") } }
            assertTrue("$fixture calls $call", code.any { it.contains(call) })
        }
    }

    /** Control: the reader sees a declaration that is there, and reports none for an activity that has none. */
    @Test fun theReaderSeesWhatIsDeclared() {
        val xml = File.createTempFile("manifest", ".xml").apply { deleteOnExit() }
        xml.writeText(
            """<manifest xmlns:android="$ANDROID"><application>
              |<activity android:name="a.With" android:configChanges="orientation|uiMode"/>
              |<activity android:name="a.Without"/>
              |</application></manifest>""".trimMargin()
        )
        assertEquals(setOf("orientation", "uiMode"), configChanges(xml, "a.With"))
        assertTrue(configChanges(xml, "a.Without").isEmpty())
    }

    private companion object {
        const val MAIN = "src/main/AndroidManifest.xml"
        const val DEBUG = "src/debug/AndroidManifest.xml"
        const val ANDROID = "http://schemas.android.com/apk/res/android"
        val IN_PLACE = setOf("orientation", "screenSize", "screenLayout", "smallestScreenSize", "uiMode")
        val FIXTURES = listOf(
            "io.kosmos.app.agents.AgentsFixtureActivity",
            "io.kosmos.app.agents.AgentsHostFixtureActivity",
            "io.kosmos.app.chat.ChatFixtureActivity",
            "io.kosmos.app.rooms.RoomsFixtureActivity",
        )
    }
}
