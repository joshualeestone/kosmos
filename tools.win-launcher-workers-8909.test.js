'use strict';
require('./test-support/tmpscope');
/**
 * #8909 (a #6916 follow-up): two ways script in the board page could still hand the board's session cookie to another
 * port on this computer, measured with #6916's rig on the Windows box:
 *   - a SharedWorker's own requests (WebView2's WebResourceRequested filter covers documents only by default);
 *   - a WebSocket to 127.0.0.1:<other port> (WebResourceRequested never sees a WebSocket handshake).
 * Now: with a Runtime that has ICoreWebView2_22, the three loopback filters are added for every request source
 * (documents, shared and service workers). WebSockets are not seen by WebView2's filters at all; they are covered from
 * the board side (its Content-Security-Policy). The live rig is parked until a release carrying #10011 is installed.
 */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SOURCE = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'KosmosLauncher.cs'), 'utf8');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

function block(start, end) {
  const at = SOURCE.indexOf(start);
  assert.notEqual(at, -1, start + ' is gone from KosmosLauncher.cs');
  const stop = SOURCE.indexOf(end, at);
  assert.notEqual(stop, -1, 'the end of ' + start + ' is gone');
  return SOURCE.slice(at, stop);
}
function method(signature) { return block(signature, '\n    }\n'); }
function inOrder(text, parts, what) {
  let at = -1;
  for (const p of parts) {
    const next = text.indexOf(p, at + 1);
    assert.ok(next > at, what + ': "' + p + '" is missing or out of order');
    at = next;
  }
}

test('#8909: ICoreWebView2_22 keeps every vtable slot in order (122 methods; the source-kinds filter is the 121st)', () => {
  assert.match(SOURCE, /\[ComImport, Guid\("db75dfc7-a857-4632-a398-6969dde26c0a"\), InterfaceType\(ComInterfaceType\.InterfaceIsIUnknown\)\]\npublic interface ICoreWebView2_22\n/);   // the #1118 registry's form, so it checks every slot by name
  const body = block('public interface ICoreWebView2_22', '\n}\n');
  const slots = body.split('\n').filter((l) => /^    (?:\[PreserveSig\] )?(?:void|int) [A-Za-z_0-9]+\(/.test(l));
  assert.equal(slots.length, 122, 'ICoreWebView2_22 does not have 122 methods: a slot would point at the wrong method');
  assert.match(slots[120], /\[PreserveSig\] int AddWebResourceRequestedFilterWithRequestSourceKinds\(\[MarshalAs\(UnmanagedType\.LPWStr\)\] string uri, int resourceContext, int requestSourceKinds\);/);
  assert.match(slots[121], /_unused_RemoveWebResourceRequestedFilterWithRequestSourceKinds\(\)/);
  assert.match(slots[0], /_unused_get_Settings\(\)/, 'the first slot after IUnknown is not get_Settings');
});

test('#8909: with ICoreWebView2_22 the loopback filters cover every request source; without it, the document filters as before; never both', () => {
  assert.match(SOURCE, /const int AllRequestSources = -1;/);
  const setup = block('ICoreWebView2_22 wv22 = webView as ICoreWebView2_22;', '// Review 5: the refusal itself');
  inOrder(setup, [
    'int firstFilter = 0;',
    'if (wv22 != null && (firstFilter = wv22.AddWebResourceRequestedFilterWithRequestSourceKinds("*127.0.0.1*", 0, AllRequestSources)) == 0)',
    'Marshal.ThrowExceptionForHR(wv22.AddWebResourceRequestedFilterWithRequestSourceKinds("*localhost*", 0, AllRequestSources));',
    'Marshal.ThrowExceptionForHR(wv22.AddWebResourceRequestedFilterWithRequestSourceKinds("*[::1]*", 0, AllRequestSources));',
    'else',
    // Review 2: the fallback says so, with the refusal's HRESULT, so a window left without the worker filters shows.
    'KosmosLauncher.NoteWorkerFilters(wv22 == null ? "this WebView2 Runtime has no ICoreWebView2_22; worker requests are not filtered"',
    '"ICoreWebView2_22 refused the worker filter (0x" + firstFilter.ToString("X8") + "); worker requests are not filtered");',
    'webView.AddWebResourceRequestedFilter("*127.0.0.1*", 0);',
    'webView.AddWebResourceRequestedFilter("*localhost*", 0);',
    'webView.AddWebResourceRequestedFilter("*[::1]*", 0);',
  ], 'the filter setup');
  assert.match(SOURCE, /internal static void NoteWorkerFilters\(string text\)\n    \{\n        try \{ OutputDebugStringW\("Kosmos #8909: " \+ text \+ "\\n"\); \} catch/, 'the fallback note no longer reaches the debugger stream');
  // The setup stays inside the try whose catch closes the window (a filter that cannot be added never loads the board).
  assert.ok(SOURCE.indexOf('ICoreWebView2_22 wv22') < SOURCE.indexOf('CouldNotHost("WebView2 would not check this window\'s requests'), 'the filter setup left its try');
});

