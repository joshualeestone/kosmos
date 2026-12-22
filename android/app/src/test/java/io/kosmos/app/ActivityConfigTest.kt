package io.kosmos.app

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/**
 * kosmos#11678: which changes MainActivity handles in place, read from the manifest. A rotation or a size change is
 * handled in place, so the board WebView keeps its page (the Kosmos+ page's address step, a board page) and the words
 * typed there. A light/dark switch, a text-size or a display-size change must still make the activity again, because
 * KosmosLauncherTheme's bar colours and the page's own light or dark look are read when it is made: handling uiMode in
 * place would leave the bars in the old look.
 */
class ActivityConfigTest {
    private fun manifest(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, MANIFEST).takeIf { it.isFile }?.let { return it }
            File(dir, "android/app/$MANIFEST").takeIf { it.isFile }?.let { return it }
            dir = dir.parentFile
        }
        error("no $MANIFEST above ${System.getProperty("user.dir")}")
    }

    /** The configChanges of the activity named [name], split on '|'; empty when it declares none. */
    fun configChanges(xml: File, name: String): Set<String> {
        val doc = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(xml)
        val activities = doc.getElementsByTagName("activity")
        val hits = (0 until activities.length).map { activities.item(it) as Element }
            .filter { it.getAttributeNS(ANDROID, "name") == name }
        assertEquals("exactly one $name in the manifest", 1, hits.size)
        val raw = hits[0].getAttributeNS(ANDROID, "configChanges")
        return raw.split('|').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    }

    @Test fun aRotationIsHandledInPlaceAndAThemeChangeIsNot() {
        val changes = configChanges(manifest(), "io.kosmos.app.MainActivity")
        assertEquals(setOf("orientation", "screenSize", "screenLayout", "smallestScreenSize"), changes)
        for (rebuilt in listOf("uiMode", "fontScale", "density", "locale")) {
            assertFalse("$rebuilt must still make the activity again (the bars and the page read it when made)", rebuilt in changes)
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
        const val MANIFEST = "src/main/AndroidManifest.xml"
        const val ANDROID = "http://schemas.android.com/apk/res/android"
    }
}
