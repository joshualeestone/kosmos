'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9832: the iPhone app's own text size control. ONE rule for every screen: the app's root sets the size, the
   chat's UIKit list carries it into its hosted cells (which do not inherit SwiftUI's environment), every direct UIKit
   font lookup asks at that size, and the Settings preview is the chat's own bubble. These read the Swift source, so
   each also checks the code it looks for is there (a renamed file must fail, not pass). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const DIR = path.join(__dirname, 'ios', 'Kosmos');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const swiftFiles = fs.readdirSync(DIR).filter((f) => f.endsWith('.swift'));

/* A direct lookup with no traits reads the PHONE's size and ignores the app's control. Exported for the control. */
function lookupsWithoutAppSize(files) {
  const bad = [];
  for (const [f, src] of files) {
    const lines = src.split('\n');
    lines.forEach((l, i) => {
      if (/^\s*\/\//.test(l)) return;
      // The one read of the phone's own size that is meant to be one: a sheet's size is worked out from it, as the root's
      // is from SwiftUI's (PresentedTextSize). Only that line, only in that file.
      if (f === 'TextSizeView.swift' && /^\s*static func phoneNow\(\) -> DynamicTypeSize \{ DynamicTypeSize\(UIApplication\.shared\.preferredContentSizeCategory\) \?\? \.large \}$/.test(l)) return;
      // Review 7: only traits built from a size category the app chose pass; a view's or window's traitCollection, .current
      // or nil all read the phone's own size on iOS 16, since nothing pushes the app's size into UIKit traits.
      if (/preferredFont\(forTextStyle:/.test(l) && !/compatibleWith:\s*UITraitCollection\(preferredContentSizeCategory:\s*UIContentSizeCategory\(/.test(l)) bad.push(`${f}:${i + 1}`);
      // Review 1: the other ways UIKit reads the phone's size, none in use today.
      else if (/UIFontMetrics\(|preferredContentSizeCategory(?!:)|adjustsFontForContentSizeCategory/.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  return bad;
}

test('#9832: every direct UIKit font lookup asks at a size category built from SwiftUI\'s size, and none uses the size-reading APIs', () => {
  // Checks the traits are built from a UIContentSizeCategory(<a SwiftUI size>), not which size; read each new lookup for that.
  const files = swiftFiles.map((f) => [f, read(f)]);
  const all = files.reduce((n, [, s]) => n + (s.match(/preferredFont\(forTextStyle:/g) || []).length, 0);
  assert.ok(all >= 2, 'the lookups this guards are there (ChatChoices and ChatView)');
  assert.deepEqual(lookupsWithoutAppSize(files), []);
  // CONTROL: a lookup without traits is caught.
  assert.deepEqual(lookupsWithoutAppSize([['X.swift', 'let h = UIFont.preferredFont(forTextStyle: .body).lineHeight']]), ['X.swift:1']);
  assert.deepEqual(lookupsWithoutAppSize([['Y.swift', 'let f = UIFontMetrics(forTextStyle: .body).scaledFont(for: x)']]), ['Y.swift:1']);
  assert.deepEqual(lookupsWithoutAppSize([['Z.swift', 'let f = UIFont.preferredFont(forTextStyle: .body, compatibleWith: .current)']]), ['Z.swift:1']);
  assert.deepEqual(lookupsWithoutAppSize([['V.swift', 'let f = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traitCollection)']]), ['V.swift:1']);
  // CONTROL: the allowed phone-size read is allowed only in TextSizeView.swift, and only as PresentedTextSize's line.
  const phoneNow = '    static func phoneNow() -> DynamicTypeSize { DynamicTypeSize(UIApplication.shared.preferredContentSizeCategory) ?? .large }';
  assert.deepEqual(lookupsWithoutAppSize([['TextSizeView.swift', phoneNow]]), []);
  assert.deepEqual(lookupsWithoutAppSize([['ChatView.swift', phoneNow]]), ['ChatView.swift:1']);
  assert.deepEqual(lookupsWithoutAppSize([['TextSizeView.swift', 'let c = UIApplication.shared.preferredContentSizeCategory']]), ['TextSizeView.swift:1']);
});

test('#9832: the app\'s root applies the size, and the chat\'s hosted cells carry it in', () => {
  assert.match(read('KosmosApp.swift'), /ContentView\(pushManager: appDelegate\.pushManager\)\s*\n\s*\.modifier\(AppTextSize\(\)\)/);
  const list = read('ChatList.swift');
  const at = list.indexOf('c.contentConfiguration = UIHostingConfiguration {');
  assert.ok(at > 0, 'ChatList hosts its rows where this test looks');
  const end = list.indexOf('.margins(', at);   // review 2: the hosted block's own end, not a fixed length
  assert.ok(end > at, 'the hosted block ends in .margins( where this test looks');
  assert.match(list.slice(at, end), /\.environment\(\\\.dynamicTypeSize, env\.dynamicTypeSize\)/,
    'a hosted cell does not inherit the app\'s size, so it must be carried in');
  // Review 4: a size change needs no redraw of its own: updateUIView stores the new environment before apply(), and
  // apply() reconfigures every row on screen on every update (`again`), so the drawn cells take the new size there.
  const upd = list.slice(list.indexOf('func updateUIView('), list.indexOf('co.apply(ids', list.indexOf('func updateUIView(')) + 'co.apply(ids'.length);
  assert.ok(upd.indexOf('co.environment = context.environment') >= 0 && upd.indexOf('co.environment = context.environment') < upd.indexOf('co.apply(ids'),
    'the new environment is stored before apply, so the reconfigured rows get the new size');
  assert.match(list, /let again = shown\.filter[^\n]*\n\s*if !again\.isEmpty \{ s\.reconfigureItems\(again\) \}/,
    'apply() no longer reconfigures the rows on screen; a text size change would leave them at the old size');
});

test('#9832: the Settings preview is the chat\'s own bubble, with no font of its own', () => {
  const v = read('TextSizeView.swift');
  const at = v.indexOf('struct TextSizePreview');
  assert.ok(at > 0);
  const preview = v.slice(at);
  assert.match(preview, /ChatBubble\(row:/, 'the preview draws ChatBubble');
  assert.doesNotMatch(preview, /\.font\(|dynamicTypeSize\(/, 'no preview-only size (the #9831 lesson)');
  // Its call spans lines since the row hold (it passes `stepped`); the call's own close is the line before Blocked.
  // Mona's place was above Chat; #9857 took the Chat section out, so it now sits between the account section and Blocked.
  assert.match(read('SettingsView.swift'), /\n\s*account\n\s*(?:\/\/[^\n]*\n\s*)*TextSizeSection\(stepped: \{[\s\S]*?\n {20}\}\)\n\s*blocked\n/,
    'the section sits between the account section and Blocked');
});

module.exports = { lookupsWithoutAppSize };
