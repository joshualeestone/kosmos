package io.kosmos.app.chat

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.util.Log
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Text
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.LinkPreview
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The colours a card is drawn in, so the chat (ChatPalette) and the room (AgentsPalette) draw the same card. */
class LinkPreviewColors(val fill: Color, val edge: Color, val primary: Color, val secondary: Color)

/**
 * kosmos#8046 (audit item 1): a link's preview under its message, ported from the iPhone's LinkPreviewCard
 * (ios/Kosmos/ChatView.swift, kosmos#7864): the site line, the title (2 lines), the page's words (3 lines), then its
 * picture at the card's width, min(width x 0.52, 220) tall, cropped. The picture came through the Mac. A tap opens the
 * address, as the link in the message does. TalkBack hears it as one button named in the iPhone's spoken words
 * (LinkPreview.spoken: the address's own host, never the page's site name first); the drawn words and picture under it
 * are not read again.
 */
@Composable
fun LinkPreviewCard(preview: LinkPreview.Preview, picture: ImageBitmap?, width: Dp, colors: LinkPreviewColors,
                    open: (String) -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier.width(width).clip(shape).background(colors.fill).border(Dp.Hairline, colors.edge, shape)
            .clickable(role = Role.Button) { open(preview.url) }
            .clearAndSetSemantics { contentDescription = LinkPreview.spoken(preview); role = Role.Button },
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text(LinkPreview.siteLine(preview), color = colors.secondary, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(preview.title, color = colors.primary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 2,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
            preview.description?.let {
                Text(it, color = colors.secondary, fontSize = 13.sp, maxLines = 3, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 3.dp))
            }
        }
        if (picture != null) {
            Image(picture, contentDescription = null, contentScale = ContentScale.Crop,
                modifier = Modifier.width(width).height(min(width * 0.52f, 220.dp)))
        }
    }
}

/**
 * A row's preview card with its picture: asks [pictures] for the picture when drawn, and again after a drop or once the
 * picture was let go past the cap (the iPhone's previewTaskKey), and opens the address as the bubble's links do (a phone
 * with no app for it does nothing). [pictures] is fixed for the screen it belongs to.
 */
@Composable
fun LinkPreviewUnder(preview: LinkPreview.Preview, pictures: LinkPreviewPictures?, width: Dp, colors: LinkPreviewColors,
                     modifier: Modifier = Modifier) {
    val store = pictures?.store?.collectAsState()?.value
    val path = preview.image
    if (pictures != null && path != null) {
        val held = store?.kept?.containsKey(path) == true
        LaunchedEffect(path, store?.generation, held) { if (!held) pictures.want(path) }
    }
    val uris = LocalUriHandler.current
    LinkPreviewCard(preview, path?.let { store?.kept?.get(it) }, width, colors,
        open = { u -> try { uris.openUri(u) } catch (_: Exception) { } }, modifier = modifier)
}

/** Drops [pictures] when the phone runs low on memory (the iPhone's memory warning); drawn cards fetch theirs again. */
@Composable
fun DropPicturesOnLowMemory(pictures: LinkPreviewPictures) {
    val context = LocalContext.current.applicationContext
    DisposableEffect(context, pictures) {
        val callbacks = object : ComponentCallbacks2 {
            override fun onTrimMemory(level: Int) {
                @Suppress("DEPRECATION")
                if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) pictures.drop()
            }
            override fun onConfigurationChanged(newConfig: Configuration) {}
            @Deprecated("Deprecated in Java")
            override fun onLowMemory() { pictures.drop() }
        }
        context.registerComponentCallbacks(callbacks)
        onDispose { context.unregisterComponentCallbacks(callbacks) }
    }
}

/**
 * The pictures for the cards of one open chat or room (the iPhone's BoardClient previewImages): fetched through the
 * Mac's own route with the screen's session, decoded off the main thread at most [LinkPreview.pictureMaxSidePx] on the
 * longer side, the newest [LinkPreview.Pictures.cap] kept, nothing on disk. [drop] on a memory warning; the whole object
 * goes with the screen. Its decisions are LinkPreview.Pictures (unit-tested); this is network and decoding.
 * Main thread only for [want] and [drop] (the store is read and written there).
 */
class LinkPreviewPictures(
    private val mac: String,
    private val cookie: suspend () -> String?,
    private val scope: CoroutineScope,
    /** The GET, kept to at most the given bytes (UrlBoardNet.fetchBytes on the phone). Called off the main thread. */
    private val fetch: (BoardRequest, Int) -> BoardBytes,
) {
    private val _store = MutableStateFlow(LinkPreview.Pictures<ImageBitmap>())
    val store: StateFlow<LinkPreview.Pictures<ImageBitmap>> = _store

    fun want(path: String) {
        val now = _store.value
        if (!now.wants(path)) return
        val since = now.generation
        _store.value = now.asking(path)
        scope.launch {
            val pic = withContext(Dispatchers.IO) {
                try {
                    val request = LinkPreview.imageRequest(mac, path, cookie()) ?: return@withContext null
                    val answer = fetch(request, LinkPreview.pictureMaxBytes)
                    val bytes = answer.bytes
                    if (answer.status !in 200..299 || bytes == null || answer.oversize ||
                        !(answer.contentType ?: "").lowercase().startsWith("image/")) return@withContext null
                    decode(bytes)
                } catch (e: Exception) {
                    Log.w(TAG, "a link preview picture could not be fetched", e)
                    null
                }
            }
            _store.value = if (pic != null) _store.value.keep(path, pic, since) else _store.value.failed(path, since)
        }
    }

    fun drop() { _store.value = _store.value.dropped() }

    private fun decode(bytes: ByteArray): ImageBitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val opts = BitmapFactory.Options().apply { inSampleSize = LinkPreview.sampleSize(bounds.outWidth, bounds.outHeight) }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)?.asImageBitmap()
    }

    private companion object { const val TAG = "LinkPreviewPictures" }
}
