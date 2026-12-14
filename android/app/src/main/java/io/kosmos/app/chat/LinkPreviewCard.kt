package io.kosmos.app.chat

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.LinkPreview
import java.io.ByteArrayInputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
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
        modifier.width(width).clip(shape).background(colors.fill).border(1.dp, colors.edge, shape)   // the iPhone's 1 pt edge
            .clickable(role = Role.Button, onClickLabel = "Open") { open(preview.url) }
            // Cleared and set, so TalkBack reads the card once; the tap is set here as well, as the file cards do, so
            // clearing the card's semantics never drops it.
            .clearAndSetSemantics {
                contentDescription = LinkPreview.spoken(preview)
                role = Role.Button
                onClick(label = "Open") { open(preview.url); true }
            },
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
 * A row's preview card with its picture: asks [pictures] for the picture when drawn, and again after a drop, after a
 * retry is due, or once the picture was let go past the cap (the iPhone's previewTaskKey), and opens the address as the
 * bubble's links do (a phone with no app for it does nothing). [pictures] is fixed for the screen it belongs to.
 */
@Composable
fun LinkPreviewUnder(preview: LinkPreview.Preview, pictures: LinkPreviewPictures<ImageBitmap>?, width: Dp,
                     colors: LinkPreviewColors, modifier: Modifier = Modifier) {
    val path = preview.image
    // Only this card's own picture, the drop count and the retry count are read, so a change to another card's picture
    // does not redraw this one.
    val store = pictures?.store?.collectAsState()
    val picture by remember(store, path) { derivedStateOf { path?.let { store?.value?.kept?.get(it) } } }
    val generation by remember(store) { derivedStateOf { store?.value?.generation ?: 0 } }
    val tick by remember(store) { derivedStateOf { store?.value?.tick ?: 0 } }
    if (pictures != null && path != null) {
        // Counted on screen while drawn, so a picture in view is never the one pushed out (LinkPreview.Pictures.keep).
        DisposableEffect(pictures, path) {
            pictures.onScreen(path)
            onDispose { pictures.offScreen(path) }
        }
        val held = picture != null
        LaunchedEffect(pictures, path, generation, tick, held) { if (!held) pictures.want(path) }
    }
    val uris = LocalUriHandler.current
    LinkPreviewCard(preview, picture, width, colors,
        open = { u -> try { uris.openUri(u) } catch (_: Exception) { } }, modifier = modifier)
}

/**
 * Drops [pictures] when the phone asks for memory back; drawn cards fetch theirs again (the iPhone's memory warning, which
 * re-fetches the same way). From Android 14 (API 34) only UI_HIDDEN and BACKGROUND are sent: BACKGROUND (the app in the
 * background and on the system's list to be cleared) drops them, UI_HIDDEN alone does not, so a short trip away keeps
 * the cards. Earlier Androids also send RUNNING_LOW and RUNNING_CRITICAL while in front, and onLowMemory.
 */
@Composable
fun DropPicturesOnLowMemory(pictures: LinkPreviewPictures<*>) {
    val context = LocalContext.current.applicationContext
    DisposableEffect(context, pictures) {
        val callbacks = object : ComponentCallbacks2 {
            override fun onTrimMemory(level: Int) { if (LinkPreview.dropsOnTrim(level)) pictures.drop() }
            override fun onConfigurationChanged(newConfig: Configuration) {}
            @Deprecated("Deprecated in Java")
            override fun onLowMemory() { pictures.drop() }
        }
        context.registerComponentCallbacks(callbacks)
        onDispose { context.unregisterComponentCallbacks(callbacks) }
    }
}

/** The pictures for one open chat, or for the rooms, on the phone: decoded as [LinkPreviewPictures.decodeBitmap]. */
fun linkPreviewPictures(mac: String, cookie: suspend () -> String?, scope: CoroutineScope,
                        fetch: (BoardRequest, Int) -> BoardBytes): LinkPreviewPictures<ImageBitmap> =
    LinkPreviewPictures(mac, cookie, scope, fetch, decode = LinkPreviewPictures.Companion::decodeBitmap)

/**
 * The pictures for the cards of one open chat or room (the iPhone's BoardClient previewImages): fetched through the
 * Mac's own route with the screen's session, decoded off the main thread at most [LinkPreview.pictureMaxSidePx] on the
 * longer side, the newest [LinkPreview.Pictures.cap] kept, nothing on disk. Its decisions are LinkPreview.Pictures and
 * LinkPreview.pictureAnswer (unit-tested), and this loop is tested with a fake fetch (LinkPreviewPicturesTest).
 * Main thread only for [want], [drop], [onScreen] and [offScreen] when [scope] is the main thread's (the store is read
 * and written there); [decode] and [fetch] run on [io]. A drop while a fetch is on its way lets the card ask again at
 * once, so the two requests can overlap; the generation check throws the first answer away, so it costs one request.
 */
class LinkPreviewPictures<T>(
    private val mac: String,
    private val cookie: suspend () -> String?,
    private val scope: CoroutineScope,
    /** The GET, kept to at most the given bytes (UrlBoardNet.fetchBytes on the phone). Called on [io]. */
    private val fetch: (BoardRequest, Int) -> BoardBytes,
    private val decode: (ByteArray) -> T?,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    /** Waits before a retry is asked for (a test passes one that does not wait). */
    private val pause: suspend (Long) -> Unit = { delay(it) },
    private val warn: (String, Throwable) -> Unit = { m, e -> Log.w(TAG, m, e) },
) {
    // At most LinkPreview.picturesAtOnce fetched and decoded at once (each answer can be up to pictureMaxBytes).
    private val gate = Semaphore(LinkPreview.picturesAtOnce)
    private val _store = MutableStateFlow(LinkPreview.Pictures<T>())   // written only on [scope]'s thread (see the class note)
    val store: StateFlow<LinkPreview.Pictures<T>> = _store

    fun want(path: String) {
        val now = _store.value
        if (!now.wants(path)) return
        val since = now.generation
        _store.value = now.asking(path)
        scope.launch {
            // TAKE with the picture, or what the answer came to (LinkPreview.pictureAnswer). Cancelled with the chat: the
            // store is then not written at all.
            val (answer, pic) = withContext<Pair<LinkPreview.Answer?, T?>>(io) {
                gate.withPermit {
                // The card may have left the screen while this waited its turn (a fast scroll): no fetch for it then.
                if ((_store.value.shown[path] ?: 0) == 0) return@withContext null to null
                try {
                    val c = cookie()
                    val request = LinkPreview.imageRequest(mac, path, c)
                        ?: return@withContext (if (LinkPreview.noSessionYet(mac, path, c)) LinkPreview.Answer.RETRY else LinkPreview.Answer.SETTLED) to null
                    val got = fetch(request, LinkPreview.pictureMaxBytes)
                    when (val a = LinkPreview.pictureAnswer(got.status, got.contentType, got.bytes, got.oversize)) {
                        // A picture that will not decode, or throws in the decoder (running out of memory included), settles:
                        // the same bytes would come again.
                        LinkPreview.Answer.TAKE -> (try { decode(got.bytes!!) } catch (e: CancellationException) { throw e }
                            catch (_: Exception) { null } catch (_: OutOfMemoryError) { null })
                            ?.let { LinkPreview.Answer.TAKE to it } ?: (LinkPreview.Answer.SETTLED to null)
                        else -> a to null
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    warn("a link preview picture could not be fetched", e)
                    LinkPreview.Answer.RETRY to null
                } }
            }
            if (pic != null) { _store.value = _store.value.keep(path, pic, since); return@launch }
            if (answer == null) { _store.value = _store.value.skipped(path, since); return@launch }
            val retry = answer == LinkPreview.Answer.RETRY
            // A retry waits, longer each time, then the store says to ask again; after the last one it settles at once.
            if (retry && _store.value.retriesLeft(path)) pause(_store.value.retryAfterMs(path))
            _store.value = _store.value.failed(path, since, retry)
        }
    }

    fun drop() { _store.value = _store.value.dropped() }

    fun onScreen(path: String) { _store.value = _store.value.onScreen(path) }
    fun offScreen(path: String) { _store.value = _store.value.offScreen(path) }

    companion object {
        private const val TAG = "LinkPreviewPictures"

        /** BitmapFactory, at [LinkPreview.sampleSize] (never decoded at full size), brought to at most 900 px on the
         *  longer side ([LinkPreview.fitted]), then turned upright by its EXIF
         *  orientation ([LinkPreview.turnFor]), as the iPhone's decoder does. The framework's ExifInterface reads it
         *  (API 24, the app's minimum: no library added). */
        fun decodeBitmap(bytes: ByteArray): ImageBitmap? {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            val opts = BitmapFactory.Options().apply { inSampleSize = LinkPreview.sampleSize(bounds.outWidth, bounds.outHeight) }
            val sampled = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
            val (fw, fh) = LinkPreview.fitted(sampled.width, sampled.height)
            val bitmap = if (fw == sampled.width && fh == sampled.height) sampled
                else Bitmap.createScaledBitmap(sampled, fw, fh, true).also { if (it !== sampled) sampled.recycle() }
            val orientation = try {
                ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            } catch (_: Exception) { ExifInterface.ORIENTATION_NORMAL }
            val turn = LinkPreview.turnFor(orientation)
            if (turn.degrees == 0f && !turn.mirror) return bitmap.asImageBitmap()
            val m = Matrix().apply { if (turn.mirror) postScale(-1f, 1f); postRotate(turn.degrees) }
            val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, m, true)
            if (upright !== bitmap) bitmap.recycle()
            return upright.asImageBitmap()
        }
    }
}
