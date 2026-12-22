package io.kosmos.app.chat

import android.graphics.BitmapFactory
import android.graphics.drawable.Animatable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.provider.Settings
import android.widget.ImageView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.board.GifPreviewer
import io.kosmos.app.board.Gifs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer

/** The colours the preview is drawn in, from the chat's palette or the room's. */
class GifColors(val card: Color, val edge: Color, val primary: Color, val secondary: Color, val accent: Color, val onAccent: Color)


/**
 * kosmos#11478: an open preview's words, kept when the screen is made again (a light/dark switch): /giphy cleared the box, so
 * without this a recreation would drop the preview and the person's words with it. Recreated, the preview opens again
 * for the same words (a fresh search, as the desktop's /giphy). [key] names the conversation, so another one starts
 * with none.
 */
@Composable
fun <T> KeepGifPreview(previewer: GifPreviewer<T>?, key: String) {
    var words by rememberSaveable(key) { mutableStateOf<String?>(null) }
    LaunchedEffect(previewer) {
        val p = previewer ?: return@LaunchedEffect
        words?.let { if (p.state.value == null) p.open(it) }
        p.state.collect { words = it?.preview?.words }
    }
}
/**
 * kosmos#11478: the decode a [GifPreviewer] hands the card. Android 9 and later draw the GIF moving (ImageDecoder's
 * AnimatedImageDrawable); Android 7 and 8 draw its first frame, as every picture there is decoded (BitmapFactory, sampled
 * to at most [maxSidePx]). Off the main thread.
 */
suspend fun decodeGif(bytes: ByteArray, maxSidePx: Int = 900): Drawable? = withContext(Dispatchers.Default) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val source = android.graphics.ImageDecoder.createSource(ByteBuffer.wrap(bytes))
        android.graphics.ImageDecoder.decodeDrawable(source) { decoder, info, _ ->
            val side = maxOf(info.size.width, info.size.height)
            if (side > maxSidePx) decoder.setTargetSampleSize((side + maxSidePx - 1) / maxSidePx)
        }
    } else {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val side = maxOf(bounds.outWidth, bounds.outHeight)
        var sample = 1
        while (side / (sample * 2) >= maxSidePx) sample *= 2
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            ?.let { BitmapDrawable(null, it) }
    }
}

/**
 * The preview above the composer (the desktop's .gif-preview): "Only you can see this", the GIF, "Powered by GIPHY", then
 * Send, Shuffle and Cancel and the line that says what is happening (read out by TalkBack as it changes). Android Back
 * cancels it, before it closes the chat or the room. Draws nothing when no preview is open.
 */
@Composable
fun GifPreviewCard(previewer: GifPreviewer<Drawable>, colors: GifColors, onSend: () -> Unit, onCancelled: () -> Unit) {
    val shown by previewer.state.collectAsState()
    val s = shown ?: return
    val p = s.preview
    BackHandler { if (previewer.cancel()) onCancelled() }
    val context = LocalContext.current
    // "Remove animations" in the phone's settings: the GIF holds its first frame, as the phone's own pictures do. Read
    // once per picture, not on every line change.
    val still = remember(s.picture) { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp).clip(RoundedCornerShape(12.dp))
            .background(colors.card).border(1.dp, colors.edge, RoundedCornerShape(12.dp)).padding(12.dp)
            .semantics { paneTitle = Gifs.previewLabel(p.words) },
    ) {
        Text(Gifs.onlyYou, color = colors.secondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        val pic = s.picture
        val gif = p.gif
        if (pic != null && gif != null) {
            val label = if (gif.title.isNotEmpty()) "GIF: ${gif.title}" else "GIF for ${p.words}"
            Box(Modifier.padding(top = 8.dp).widthIn(max = 320.dp).heightIn(max = 220.dp)
                .aspectRatio(gif.width.toFloat() / gif.height.toFloat(), matchHeightConstraintsFirst = gif.height > gif.width)
                .clip(RoundedCornerShape(8.dp)).semantics { contentDescription = label }) {
                AndroidView(
                    factory = { ImageView(it).apply { scaleType = ImageView.ScaleType.FIT_CENTER; importantForAccessibility = ImageView.IMPORTANT_FOR_ACCESSIBILITY_NO } },
                    update = { view ->
                        if (view.drawable !== pic) {
                            (view.drawable as? Animatable)?.stop()
                            view.setImageDrawable(pic)
                        }
                        (pic as? Animatable)?.let { if (still) it.stop() else if (!it.isRunning) it.start() }
                    },
                    onRelease = { view -> (view.drawable as? Animatable)?.stop(); view.setImageDrawable(null) },
                )
            }
        }
        gif?.let(Gifs::byLine)?.takeIf { pic != null }?.let {
            Text(it, color = colors.secondary, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
        }
        Text(Gifs.attribution, color = colors.secondary, fontSize = 11.sp, modifier = Modifier.padding(top = 6.dp))
        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GifButton("Send", p.sendOn, colors, filled = true, onClick = onSend)
            GifButton("Shuffle", p.shuffleOn, colors, onClick = { previewer.shuffle() })
            GifButton("Cancel", true, colors, onClick = { if (previewer.cancel()) onCancelled() })
        }
        Text(p.line, color = colors.secondary, fontSize = 13.sp,
            modifier = Modifier.padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite })
    }
}

@Composable
private fun GifButton(word: String, on: Boolean, colors: GifColors, filled: Boolean = false, onClick: () -> Unit) {
    val ground = if (filled && on) colors.accent else Color.Transparent
    val ink = when { !on -> colors.secondary; filled -> colors.onAccent; else -> colors.primary }
    Box(
        Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(20.dp)).background(ground)
            .border(1.dp, if (filled && on) colors.accent else colors.edge, RoundedCornerShape(20.dp))
            .clickable(enabled = on, role = Role.Button, onClick = onClick)
            .semantics { if (!on) disabled() }
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(word, color = ink, fontSize = 15.sp, fontWeight = if (filled) FontWeight.SemiBold else FontWeight.Normal) }
}
