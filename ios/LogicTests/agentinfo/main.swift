import Foundation
// Tests for the agent page (kosmos#7267: Profile | AI Settings), compiled for macOS with the files run-agentinfo.sh
// lists. It prints every case and ends with one verdict line; a missing verdict means the run did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? ".")
let boardPage = (try? String(contentsOf: repo.appendingPathComponent("web/index.html"), encoding: .utf8)) ?? ""
check(boardPage.count > 100_000, "premise: the board's page was read")
let mac = URL(string: "https://studio.kosmosplus.com")!

section("one agent's row of /api/status")
let status = #"{"agents":[{"sessionName":"cleo","name":"Cleo","role":"Designer","runner":"","modelName":"Opus 5.5","running":true,"profile":{"reportsTo":"dana"},"account":{"label":"Work account","provider":"anthropic"}},{"sessionName":"gus","name":"","runner":"codex","modelName":"o3","running":false,"state":"stopped","plannedModelName":"GPT 5.6 Sol","account":{"provider":"alibaba"}},{"sessionName":"eli","runner":"gemini","running":true,"modelName":"Gemini 3.8 Flash","settingModelName":"Gemini 3.8 Pro"}]}"#
let cleo = Board.parseAgentDetails(Data(status.utf8), session: "cleo")
check(cleo?.name == "Cleo" && cleo?.role == "Designer" && cleo?.reportsTo == "dana" && cleo?.accountLabel == "Work account", "the fields the page reads")
let roles = Board.parseAgentDetails(Data(#"{"agents":[{"sessionName":"r","role":"From the file","profile":{"role":"Saved by the person"}}]}"#.utf8), session: "r")
check(roles?.role == "Saved by the person", "the saved role first, as the board (review 2)")
let parsedOnly = Board.parseAgentDetails(Data(#"{"agents":[{"sessionName":"p","role":"project manager"}]}"#.utf8), session: "p")!
let seo = Board.parseAgentDetails(Data(#"{"agents":[{"sessionName":"q","role":"SEO specialist"}]}"#.utf8), session: "q")!
let titles = Board.parseRoleTitles(Data(#"{"roles":[{"label":"Project Manager"},{"label":""}]}"#.utf8))
check(Board.roleLine(parsedOnly, titles: titles) == "Project Manager", "a parsed role that is one of the catalogue's: its own label (review 3)")
check(Board.roleLine(parsedOnly, titles: nil) == "Project manager" && Board.roleLine(seo, titles: titles) == "SEO specialist", "else a capital first letter only, never title case")
check(Board.roleLine(roles!, titles: ["saved by the person": "X"]) == "Saved by the person", "a chosen role is never rewritten")
check(boardPage.contains("return parsed.charAt(0).toUpperCase() + parsed.slice(1);") && boardPage.contains("const known = titles && titles.get(parsed.trim().toLowerCase());"), "the board's roleLine still")
let failedRestart = Board.parseAgentDetails(Data(#"{"agents":[{"sessionName":"f","state":"needs_you","disruption":{"failed":true},"modelName":"Opus 5","plannedModelName":"Haiku 4.5"}]}"#.utf8), session: "f")!
check(failedRestart.stopped && Board.modelLine(failedRestart) == "Claude Haiku 4.5", "a restart that did not come back is not running, as the board's card")
func acct(_ a: String) -> String? { Board.parseAgentDetails(Data(("{\"agents\":[{\"sessionName\":\"a\",\"account\":" + a + "}]}").utf8), session: "a")?.accountLabel }
check(acct(#"{"name":"Work","email":"w@x","keyTail":"1234","label":"account-b"}"#) == "Work" && acct(#"{"email":"w@x","label":"account-b"}"#) == "w@x"
      && acct(#"{"keyTail":"1234","label":"account-b"}"#) == "API key ending 1234" && acct(#"{"label":"account-b"}"#) == "account-b", "the board's acctParenthetical order")
check(boardPage.contains("acct.name || acct.email || (acct.keyTail ? 'API key ending ' + acct.keyTail : '') || acct.label"), "the board's order still")
let stoppedLive = Board.parseAgentDetails(Data(#"{"agents":[{"sessionName":"s","state":"stopped","running":true,"modelName":"Opus 5","plannedModelName":"Haiku 4.5"}]}"#.utf8), session: "s")!
check(stoppedLive.stopped && Board.modelLine(stoppedLive) == "Claude Haiku 4.5", "a live pane in state stopped: what it will start on, as the board's card")
check(Board.parseAgentDetails(Data(status.utf8), session: "nobody") == nil, "an agent not in the answer: nothing, never another agent's row")
check(Board.parseAgentDetails(Data("<html>sign in</html>".utf8), session: "cleo") == nil, "the gate's sign-in page is not a read")
let gus = Board.parseAgentDetails(Data(status.utf8), session: "gus")!
check(gus.name == "gus" && gus.running == false, "an empty name falls back to the session; running false is read")

section("the model line, as the board's modelLine")
check(Board.modelLine(cleo!) == "Claude Opus 5.5", "Claude: provider first")
func d(_ runner: String, model: String? = nil, planned: String? = nil, setting: String? = nil, running: Bool = true, provider: String? = nil, never: Bool = false, stopped: Bool = false) -> Board.AgentDetails {
    Board.AgentDetails(session: "x", name: "X", role: nil, reportsTo: nil, runner: runner, modelName: model, plannedModelName: planned,
                       settingModelName: setting, neverRecorded: never, accountProvider: provider, accountLabel: nil, running: running, stopped: stopped)
}
check(Board.modelLine(d("", model: "Claude Haiku 4.5")) == "Claude Haiku 4.5", "no Claude Claude")
check(Board.modelLine(d("", model: "Opus 5", planned: "Haiku 4.5", running: false, stopped: true)) == "Claude Haiku 4.5", "stopped: what it will start on")
check(Board.modelLine(d("", model: "Opus 5", planned: "Haiku 4.5", running: true)) == "Claude Opus 5", "running: what it runs")
check(Board.modelLine(gus) == "Qwen GPT 5.6 Sol" , "Qwen runs on codex and is never OpenAI")
check(Board.modelLine(d("codex", model: "o3")) == "OpenAI o3" && Board.modelLine(d("codex", model: "GPT 5.6")) == "GPT 5.6" && Board.modelLine(d("codex")) == "OpenAI Codex", "codex")
check(Board.modelLine(Board.parseAgentDetails(Data(status.utf8), session: "eli")!) == "Gemini 3.8 Flash (set to Gemini 3.8 Pro)", "a Gemini that fell back says what it was set to")
check(Board.modelLine(d("grok")) == "Grok" && Board.modelLine(d("antigravity")) == "Gemini (Google subscription)" && Board.modelLine(d("muse")) == "Meta Muse", "the provider while no model is known")
var ownedNoModel = d(""); ownedNoModel.isNamedOurs = true
check(Board.modelLine(d("")) == "No model recorded" && Board.modelLine(ownedNoModel) == "No model recorded: set it in AI Settings" && Board.modelLine(d("", never: true)) == "Made before Kosmos recorded this", "no model: the board's words (kosmos#8667: set it in AI Settings only for an agent Kosmos started)")
check(Board.aiSettingsModelLine(d("")) == "No model recorded" && Board.aiSettingsModelLine(ownedNoModel) == "No model recorded" && Board.aiSettingsModelLine(d("", never: true)) == "Made before Kosmos recorded this" && Board.aiSettingsModelLine(d("codex")) == "OpenAI Codex", "kosmos#8667: inside AI Settings the no-model line is short; every other line as the card")
for phrase in ["if (a.runner === 'codex') return name ? (/^(?:gpt|openai|codex)\\b/i.test(name) ? name : 'OpenAI ' + name) : 'OpenAI Codex';",
               "if (a.runner === 'antigravity') return name || 'Gemini (Google subscription)';",
               "if (!name) return a.neverRecorded === true ? 'Made before Kosmos recorded this' : a.isNamedOurs === true ? 'No model recorded: set it in AI Settings' : 'No model recorded';",
               "return /^claude/i.test(name) ? name : 'Claude ' + name;"] {
    check(boardPage.contains(phrase), "the board's modelLine still says: \(phrase.prefix(60))")
}
check(Board.runnerMark(d("")) == "MarkClaude" && Board.runnerMark(gus) == "MarkQwen" && Board.runnerMark(d("codex")) == "MarkOpenAI"
      && Board.runnerMark(d("antigravity")) == "MarkGemini" && Board.runnerMark(d("muse")) == "MarkMeta" && Board.runnerMark(d("weird")) == nil, "each runner's mark")
check(Board.reportsToWords(cleo!, names: ["dana": "Dana"]) == "Dana" && Board.reportsToWords(gus, names: [:]) == "You", "reports to: a name, or you")

section("the board link lands on AI Settings (kosmos#7280)")
let link = URL(string: "https://studio.kosmosplus.com/?tab=detail&agent=cleo")!
check(Board.withBoardSection(link, "model")?.absoluteString == "https://studio.kosmosplus.com/?tab=detail&agent=cleo&sec=model", "sec=model appended")
check(Board.withBoardSection(URL(string: "https://studio.kosmosplus.com/?tab=detail&agent=cleo&sec=talk")!, "model")?.absoluteString.hasSuffix("agent=cleo&sec=model") == true, "one sec, ours")
check(Board.withBoardSection(link, "talk") == nil && Board.withBoardSection(URL(string: "https://studio.kosmosplus.com/?tab=projects")!, "model") == nil, "only the board's section names, only on an agent link")

section("saving the name and role")
let save = Board.profileSaveRequest(mac: mac, session: "cleo", name: " Cleo ", role: "Lead designer", shownName: "Cleo")
let saveBody = save?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(save?.httpMethod == "PUT" && save?.url?.path == "/api/agent/cleo/profile", "PUT to the agent's profile")
check(saveBody?["role"] as? String == "Lead designer" && saveBody?["displayName"] == nil, "an unchanged name is not sent (never re-checked for a clash)")
let renamed = Board.profileSaveRequest(mac: mac, session: "cleo", name: "Cleo B", role: "", shownName: "Cleo")
check((renamed?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["displayName"] as? String == "Cleo B", "a changed name is")
check(Board.profileSaveRequest(mac: mac, session: "cleo", name: "  ", role: "", shownName: "Cleo") == nil, "no name: nothing sent")
let long = Board.profileSaveRequest(mac: mac, session: "cleo", name: String(repeating: "n", count: 81), role: String(repeating: "r", count: 90), shownName: "Cleo")
let longBody = long?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check((longBody?["displayName"] as? String)?.count == 80 && (longBody?["role"] as? String)?.count == 80, "over the route's 80: cut to 80, as the board's Save (never a false no-answer)")
check(Board.capped(String(repeating: "😀", count: 50)).utf16.count == 80 && Board.capped(String(repeating: "😀", count: 50)).count == 40, "80 in UTF-16 units, the route's count, cut between whole emoji")
check(Board.profileSaveRequest(mac: mac, session: "../x", name: "A", role: "", shownName: "B") == nil, "a session that is not one: no request")
check(Board.profileSaveResult(status: 200, body: Data(#"{"role":"x"}"#.utf8)) == .saved("Saved."), "saved")
func said(_ json: String, running: Bool = true, before: String = "Bob", typed: String = "Scarlet") -> String {
    if case .saved(let s) = Board.profileSaveResult(status: 200, body: Data(json.utf8), running: running, before: before, typed: typed) { return s }
    return "not saved"
}
check(said(#"{"renamed":{"changed":true,"ok":true,"was":"Bob"}}"#) == "Saved. Bob will not answer to Scarlet until you restart it. You can restart it from your computer.", "renamed while running: both names, and where to restart")
check(said(#"{"renamed":{"changed":true,"ok":true}}"#, before: "Scarlet") == "Saved. Its instructions say the new name too, so restart it when you are ready and it will know.", "running, name not edited here: the board's sentence")
check(said(#"{"renamed":{"changed":true,"ok":true,"was":""}}"#) == "Saved. Bob will not answer to Scarlet until you restart it. You can restart it from your computer.", "an empty was falls back to the shown name, as the board's ren.was || wasCalled")
check(said(#"{"renamed":{"changed":true,"ok":true,"was":"Bob"}}"#, running: false) == "Saved. It will know its new name when it next starts.", "stopped: no restart claim")
check(said(#"{"renamed":{"changed":false,"ok":false,"because":"we could not update its instructions"}}"#) == "Saved here, but we could not update its instructions.", "a partial save says so")
check(said(#"{"reports":{"state":"told"}}"#, typed: "Bob") == "Saved. They are running on what they read when they started, so restart them to use it now. You can restart them from your computer." && said(#"{"reports":{"state":"told"}}"#, running: false, typed: "Bob") == "Saved.", "reports-to told: restart only while running")
check(said(#"{"reports":{"state":"could_not","because":"its file is locked"}}"#, typed: "Bob") == "Saved here, but its file is locked.", "reports-to could not")
check(said(#"{"renamed":{"changed":false,"ok":false,"because":"a"},"reports":{"state":"could_not","because":"b"}}"#, typed: "Bob") == "Saved here, but b.", "both could not: the reports-to reason last, as the board (review 5)")
check(said(#"{"renamed":{"changed":false,"ok":false,"because":"a"},"reports":{"state":"told"}}"#, running: false, typed: "Bob") == "Saved.", "the board's order: reports told while stopped ends on Saved.")
let boardSave = boardPage.components(separatedBy: .newlines).joined(separator: " ")
for phrase in ["'Saved. Its instructions say the new name too, so restart it when you are ready and it will know.'", "'Saved. It will know its new name when it next starts.'",
               "'Saved here, but ' + ren.because + '.'", "' will not answer to '", "' until you restart it. '",
               "They are running on what they read when they started, so restart them to use it now."] {
    check(boardSave.contains(phrase), "the board's save still says: \(phrase.prefix(50))")
}
check(Board.profileSaveResult(status: 400, body: Data(#"{"error":"an agent cannot report to itself"}"#.utf8)) == .refused("An agent cannot report to itself."), "the route's reason, as a sentence")
check(Board.profileSaveResult(status: 200, body: Data("<html>".utf8)) == .refused("We could not tell whether that saved. Look again in a moment."), "a 200 this build cannot read: never said saved, never said failed (review 4)")
check(Board.profileSaveResult(status: 500, body: Data("<html>".utf8)) == .refused("We could not save that."), "an error with no reason: could not save")
check(Board.agentPageOnBoardOnly("Angel") == "Angel\u{2019}s settings can be changed on your computer\u{2019}s board." && !Board.isAgentSession("Angel"), "a session the phone will not request: said plainly (review 4)")
check(Board.profileSaveResult(status: 0, body: nil) == .noAnswer, "no answer")

section("instructions and skills")
check(Board.parseInstructions(Data(#"{"exists":false,"editable":true,"text":""}"#.utf8)) == "", "no file yet: empty, not unreadable")
check(Board.parseInstructions(Data(#"{"exists":false,"editable":false,"because":"it is a link"}"#.utf8)) == nil, "a file that cannot be read is never \"no instructions yet\" (review 2)")
check(Board.parseInstructions(Data(#"{"exists":true,"text":"Be kind."}"#.utf8)) == "Be kind.", "the text")
check(Board.parseInstructions(Data("x".utf8)) == nil, "unreadable")
check(Board.parseSkills(Data(#"{"ok":true,"skills":[{"name":"Minutes","key":"minutes"},{"name":"Minutes","key":"minutes-2"},{"name":""}]}"#.utf8))?.map(\.key) == ["minutes", "minutes-2"], "the skills, keyed (two may share a name)")
check(Board.parseSkills(Data(#"{"ok":false,"because":"x"}"#.utf8)) == nil, "the route could not: unreadable, never \"none\"")

// kosmos#7840: the Profile shows an ordinary agent's real instructions and skills, and otherwise says why, in the words
// of whoever could not: the phone ("did not answer") or the board (its own because or error).
func answer(_ code: Int, _ body: String) -> (Data, HTTPURLResponse) {
    (Data(body.utf8), HTTPURLResponse(url: URL(string: "https://mac.example/x")!, statusCode: code, httpVersion: nil, headerFields: nil)!)
}
// The board's answers for an ordinary agent, in the shapes engine/instructions.read and the skills route send.
check(Board.instructionsRead(answer(200, #"{"exists":true,"editable":true,"text":"You look after the catalogue.","path":"/x/CLAUDE.md"}"#)) == .got("You look after the catalogue."), "an ordinary agent's instructions are shown")
check(Board.skillsRead(answer(200, #"{"ok":true,"skills":[{"key":"minutes","name":"Meeting minutes"}]}"#)) == .got([Board.Skill(key: "minutes", name: "Meeting minutes")]), "an ordinary agent's skills are shown")
check(Board.skillsRead(answer(200, #"{"ok":true,"skills":[]}"#)) == .got([]), "no skills is none, not a failure")
check(Board.instructionsRead(nil) == .unanswered(Board.macNoAnswer), "no answer: the phone says its computer did not answer")
check(Board.skillsRead(nil) == .unanswered(Board.macNoAnswer), "no answer for skills too")
check(Board.instructionsRead(answer(200, #"{"exists":false,"editable":false,"because":"it has no folder of its own on this computer yet"}"#)) == .refused("It has no folder of its own on this computer yet."), "the board's own reason, as a sentence")
check(Board.skillsRead(answer(404, #"{"ok":false,"because":"there is no agent by that name on this computer"}"#)) == .refused("There is no agent by that name on this computer."), "a refusal says the board's reason")
check(Board.instructionsRead(answer(404, #"{"error":"no agent by that name"}"#)) == .refused("No agent by that name."), "an error word is used when there is no because")
check(Board.instructionsRead(answer(502, "<html>bad gateway</html>")) == .unanswered(Board.profileCannotRead), "a relay's error page is not the board answering")
check(Board.instructionsRead(answer(200, "x")) == .unanswered(Board.profileCannotRead), "an unreadable 200 is not shown as instructions")
// What the section shows after a read (Board.profileNext).
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(nil)) == ("Old text", nil), "no answer keeps the instructions already shown")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(502, "<html>bad gateway</html>"))) == ("Old text", nil), "a relay's error page keeps them too")
check(Board.profileNext(shown: nil as String?, read: Board.instructionsRead(nil)) == (nil, Board.macNoAnswer), "no answer with nothing shown says the computer did not answer")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(404, #"{"ok":false,"because":"it was removed"}"#))) == (nil, "It was removed."), "a refusal replaces what was shown with its reason")
check(Board.profileNext(shown: nil as String?, read: Board.instructionsRead(answer(200, #"{"exists":true,"text":"New"}"#))) == ("New", nil), "a good read after a reason shows the value and drops the reason")
check(Board.profileNext(shown: [Board.Skill(key: "a", name: "A")], read: Board.skillsRead(nil)) == ([Board.Skill(key: "a", name: "A")], nil), "no answer keeps the skills already shown")
// A gate or a failure for now is not a decision about the agent: it keeps what was shown, and never shows a gate's words.
check(Board.instructionsRead(answer(403, #"{"error":"this board belongs to the account that started it; open it with `kosmos open`"}"#)) == .unanswered(Board.phoneShutOut), "a 403 from a gate says the phone was not let in, not the gate's words")
check(Board.instructionsRead(answer(401, #"{"error":"x"}"#)) == .unanswered(Board.phoneShutOut), "a 401 with words is still the phone not let in")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(401, #"{"error":"x"}"#))) == ("Old text", nil), "a 401 keeps the instructions shown")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(500, #"{"error":"those instructions could not be read"}"#))) == ("Old text", nil), "a 500 with words keeps the instructions shown")
check(Board.profileNext(shown: nil as String?, read: Board.instructionsRead(answer(500, #"{"error":"those instructions could not be read"}"#))) == (nil, "Those instructions could not be read."), "a 500 with nothing shown gives the board's words")
check(Board.profileNext(shown: [Board.Skill(key: "a", name: "A")], read: Board.skillsRead(answer(403, "{}"))) == ([Board.Skill(key: "a", name: "A")], nil), "a 403 keeps the skills shown")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(429, #"{"error":"too many requests"}"#))) == ("Old text", nil), "a 429 is not now: it keeps what was shown")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(408, #"{"error":"timed out"}"#))) == ("Old text", nil), "a 408 is not now too")
check(Board.instructionsRead(answer(404, #"{"because":"","error":"no agent by that name"}"#)) == .refused("No agent by that name."), "an empty because does not hide the error word")
check(Board.profileNext(shown: [Board.Skill(key: "a", name: "A")], read: Board.skillsRead(answer(200, #"{"ok":false,"because":"we could not read the skills folder","skills":[]}"#))) == ([Board.Skill(key: "a", name: "A")], nil), "the skills folder read failing keeps the list shown")
check(Board.profileNext(shown: nil as [Board.Skill]?, read: Board.skillsRead(answer(200, #"{"ok":false,"because":"we could not read the skills folder","skills":[]}"#))) == (nil, "We could not read the skills folder."), "with nothing shown it says why")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(200, #"{"exists":false,"editable":false}"#))) == ("Old text", nil), "a 200 that is not the thing and gives no words keeps what was shown")
check(Board.profileNext(shown: [Board.Skill(key: "a", name: "A")], read: Board.skillsRead(answer(404, #"{"ok":false,"because":"it was removed"}"#))) == (nil, "It was removed."), "a refusal replaces the skills shown")

section("fresh start")
let compact = Board.freshConfirm(.compact, name: "Cleo")
check(compact.title == "Compact Cleo\u{2019}s memory?" && compact.go == "Compact Cleo\u{2019}s memory", "the board's dialog words")
for phrase in [" summarises this session to make room and keeps going. Fine detail from earlier in the session may be lost. What it agreed to stays. Its instructions are not read again, so a changed file still needs a restart.",
               " forgets this session. Anything it was part way through ends, including anything it agreed to and has not done yet. Its instructions and its files are untouched, and not read again; a changed file still needs a restart.",
               "Compact: summarise and keep going", "Clear: start over, loses what it is holding", "Each one shows what it stands to lose before you choose.",
               "'Asked it to compact. ' : 'Asked it to clear. '", "'It does this the moment it is between tasks.'", "'It could not be done just now.'"] {
    check(boardPage.contains(phrase), "the board still says: \(phrase.prefix(50))")
}
check(Board.freshConfirm(.clear, name: "Cleo").small.hasPrefix("Cleo forgets this session."), "Clear's sentence")
let fr = Board.freshRequest(mac: mac, session: "cleo", .clear)
check(fr?.httpMethod == "POST" && fr?.url?.path == "/api/agent/cleo/clear", "POST to clear")
check(Board.freshResult(.compact, status: 200, body: Data(#"{"delivery":{"state":"sent"}}"#.utf8)) == ("Asked it to compact. It does this the moment it is between tasks.", true), "asked")
check(Board.freshResult(.clear, status: 200, body: Data(#"{"delivery":{"state":"sent","paneNote":"It is busy; it will clear after."}}"#.utf8)).sentence == "Asked it to clear. It is busy; it will clear after.", "the pane's own note")
check(Board.freshResult(.clear, status: 409, body: Data(#"{"delivery":{"state":"could_not","because":"Its window is gone."}}"#.utf8)) == ("Its window is gone.", false), "could not: its reason")
check(Board.freshResult(.clear, status: 0, body: nil) == ("We could not reach Kosmos.", false), "no answer")
check(Board.freshResult(.clear, status: 200, body: Data("{}".utf8)).ok == false, "no delivery to read: never said to have gone")
check(Board.freshResult(.clear, status: 404, body: Data(#"{"error":"no agent by that name"}"#.utf8)) == ("No agent by that name.", false), "a refusal before delivery: the route's own words")


section("switch provider (kosmos#8626, the board's changeProviderNow)")
func det(_ row: String) -> Board.AgentDetails { Board.parseAgentDetails(Data(("{\"agents\":[{\"sessionName\":\"a\"," + row + "}]}").utf8), session: "a")! }
let onClaude = det(#""runner":"","isNamedOurs":true,"account":{"provider":"anthropic"}"#)
let onCodex = det(#""runner":"codex","isNamedOurs":true"#)
let onQwen = det(#""runner":"codex","isNamedOurs":true,"account":{"provider":"alibaba"}"#)
let onSeek = det(#""runner":"","isNamedOurs":true,"account":{"provider":"deepseek"}"#)
check(Board.providerOf(onClaude) == "anthropic" && Board.providerOf(onCodex) == "openai" && Board.providerOf(onQwen) == "alibaba"
      && Board.providerOf(det(#""runner":"gemini""#)) == "google" && Board.providerOf(det(#""runner":"grok""#)) == "xai"
      && Board.providerOf(det(#""runner":"muse""#)) == "meta" && Board.providerOf(onSeek) == "deepseek", "providerOf, as the board's")
check(boardPage.contains("const providerOf = (a) => ((a && a.runner === 'codex') ? ((a.account && a.account.provider === 'alibaba') ? 'alibaba' : 'openai')"), "the board's providerOf still")
let accountsJSON = #"{"accounts":[{"provider":"anthropic","dir":"/c/main","email":"me@x","memoryShared":true,"isDefault":true},{"provider":"anthropic","dir":"/c/solo","email":"solo@x","memoryShared":false},{"provider":"openai","dir":"/o/one","name":"Work","keyTail":"9A1F","connection":{"state":"ok"}},{"provider":"openai","dir":"/o/dead","email":"d@x","connection":{"state":"none"}},{"provider":"google","dir":"/g/k","keyTail":"77","offerable":false},{"provider":"xai","dir":"/x/k","keyTail":"55","connection":{"badge":"rejected","state":"ok"}},{"provider":"alibaba","dir":"/q/k","label":"Qwen endpoint"}]}"#
let rows = Board.parseSwitchAccounts(Data(accountsJSON.utf8))!
check(Board.parseSwitchAccounts(Data("<html>sign in</html>".utf8)) == nil, "the gate's page is not a list (the board's unreadable state)")
check(Board.switchAccounts(rows, for: .anthropic) == [Board.SwitchAccount(dir: "/c/main", label: "me@x", isDefault: true)], "Claude: only an account that shares the agents' history (#5091)")
check(Board.switchAccounts(rows, for: .openai).map(\.label) == ["Work"], "OpenAI: a dead sign-in is left out; a keyed row is named by its name")
check(Board.switchAccounts(rows, for: .google).isEmpty, "an unofferable row is left out")
check(Board.switchAccounts(rows, for: .xai).map(\.dir) == ["/x/k"], "a rejected badge is still listed, as the board's list (review 1)")
check(Board.switchTargets(onClaude, accounts: rows) == [.openai, .alibaba], "Claude agent: the providers with a live account, never its own; Grok's only row is rejected, so Grok is not offered")
let badged = Board.parseSwitchAccounts(Data(#"{"accounts":[{"provider":"anthropic","dir":"/c/b","email":"b@x","memoryShared":true,"connection":{"badge":"rejected","state":"ok"}},{"provider":"openai","dir":"/o/b","email":"o@x","connection":{"badge":"signed_out","state":"ok"}},{"provider":"xai","dir":"/x/b","keyTail":"11","connection":{"badge":"signed_out","state":"ok"}}]}"#.utf8))!
check(Board.switchTargets(onQwen, accounts: badged) == [.anthropic, .openai], "a badged Claude or OpenAI account is still a target, as the board's Move (review 1, finding 5)")
check(!Board.switchTargets(onQwen, accounts: badged).contains(.xai), "CONTROL: a badged Grok row does not make Grok a target (acctOfferableTarget)")
check(boardPage.contains("const has = known && (accounts || []).some((x) => x && acctProvider(x) === opt.value && acctOfferableTarget(x)"), "the board's keyed-provider gate still")
func nameOf(_ j: String) -> String { Board.accountName(try! JSONSerialization.jsonObject(with: Data(j.utf8)) as! [String: Any]) }
check(nameOf(#"{"provider":"alibaba","local":true,"dir":"/q/1"}"#) == "Qwen on this computer" && nameOf(#"{"provider":"alibaba","baseUrl":"https://dashscope.example.com/v1","dir":"/q/2"}"#) == "dashscope.example.com"
      && nameOf(#"{"provider":"alibaba","dir":"/q/3"}"#) == "Qwen endpoint", "Qwen rows: the board's words, never a folder path (review 1)")
check(nameOf(#"{"provider":"anthropic","name":"Studio","email":"s@x"}"#) == "Studio" && nameOf(#"{"provider":"anthropic","email":"s@x","label":"account-b"}"#) == "s@x", "a chosen name, then the email")
check(Board.switchNothingLine(det(#""runner":"muse""#)) == "Moving an agent on Meta Muse to another provider is not offered yet." && boardPage.contains("'Moving an agent on Meta Muse to another provider is not offered yet.'"), "Meta Muse: the board's own sentence (review 1)")
check(!Board.switchNothingLine(onClaude).contains("Meta") && Board.switchNothingLine(onClaude).hasPrefix("There is nothing this phone can switch it to."), "otherwise: about what this phone can offer, never a claim about the computer (review 2)")
let oaReq = Board.openaiModelsRequest(mac: mac, dir: "/Users/x/.codex a&b")!
check(oaReq.url?.path == "/api/accounts/openai/models" && URLComponents(url: oaReq.url!, resolvingAgainstBaseURL: false)?.queryItems?.first?.value == "/Users/x/.codex a&b", "the OpenAI models read carries the folder whole, an & included")
check(Board.switchTargets(onCodex, accounts: rows) == [.anthropic, .alibaba], "OpenAI agent: back to Claude, or Qwen")
check(Board.switchTargets(det(#""runner":"","isNamedOurs":false"#), accounts: rows).isEmpty, "an agent the board does not name as its own: nothing offered")
check(Board.switchTargets(det(#""runner":"","isNamedOurs":true,"neverRecorded":true"#), accounts: rows).isEmpty, "a never-recorded agent: nothing offered")
check(Board.switchTargets(det(#""runner":"muse","isNamedOurs":true"#), accounts: rows).isEmpty, "Meta Muse: not offered, as the board")
check(Board.switchTargets(det(#""runner":"","isNamedOurs":true"#), accounts: rows) != [] , "CONTROL: the same agent, ours and recorded, is offered some")
check(boardPage.contains("&& (keyed !== 'anthropic' || x.memoryShared));") && boardPage.contains("return c.state !== 'none';") && boardPage.contains("if (c.badge) return c.badge !== 'rejected' && c.badge !== 'signed_out';"), "the board's account filter still")
let claudeModels = Board.parseSwitchModels(Data(#"{"roles":[],"models":[{"key":"opus","label":"Claude Opus 5.5","default":true},{"key":"haiku","label":"Claude Haiku 5.5"}]}"#.utf8), openai: false)
check(claudeModels.map(\.key) == ["opus", "haiku"] && claudeModels[0].isDefault, "Claude's models from /api/roles")
let oaModels = Board.parseSwitchModels(Data(#"{"ok":true,"models":[{"key":"gpt-5.6","label":"GPT 5.6"}]}"#.utf8), openai: true)
check(oaModels.map(\.key) == ["", "gpt-5.6"], "OpenAI: let it choose first, then the account's list")
check(Board.parseSwitchModels(Data(#"{"ok":false,"models":[{"key":"gpt-5.6"}]}"#.utf8), openai: true).isEmpty, "an OpenAI list that is not ok: no menu")
let sw = Board.providerSwitchRequest(mac: mac, session: "cleo", to: .openai, account: "/o/one", picked: true, model: "gpt-5.6")!
let swBody = try! JSONSerialization.jsonObject(with: sw.httpBody!) as! [String: Any]
check(sw.httpMethod == "POST" && sw.url?.path == "/api/agent/cleo/provider", "the board's route")
check(swBody["provider"] as? String == "openai" && swBody["account"] as? String == "/o/one" && swBody["picked"] as? Bool == true && swBody["model"] as? String == "gpt-5.6", "provider, account, picked and model, as the board sends them")
let swLet = try! JSONSerialization.jsonObject(with: Board.providerSwitchRequest(mac: mac, session: "cleo", to: .openai, account: "/o/one", picked: false, model: "")!.httpBody!) as! [String: Any]
check(swLet["model"] == nil && swLet["picked"] as? Bool == false, "let OpenAI choose: no model sent; not picked when not touched")
let swQwen = try! JSONSerialization.jsonObject(with: Board.providerSwitchRequest(mac: mac, session: "cleo", to: .alibaba, account: nil, picked: true, model: "x")!.httpBody!) as! [String: Any]
check(swQwen["model"] == nil && swQwen["account"] is NSNull && swQwen["picked"] as? Bool == false, "a provider that picks its own model: none sent; no account means not picked")
check(Board.providerSwitchRequest(mac: mac, session: "../x", to: .openai, account: nil, picked: false, model: nil) == nil, "not an agent's name: no request")
check(boardPage.contains("provider: want,") && boardPage.contains("...(pickedModel ? { model: pickedModel.key } : {}),"), "the board's body still")
check(Board.providerSwitchResult(status: 200, body: Data(#"{"outcome":"changed","because":"Cleo is on OpenAI now."}"#.utf8)) == ("Cleo is on OpenAI now.", true), "changed: the route's own sentence")
check(Board.providerSwitchResult(status: 200, body: Data(#"{"outcome":"partial","because":"We saved the switch to OpenAI, but could not start it again."}"#.utf8)).ok == false, "partial is not a success")
check(Board.providerSwitchResult(status: 400, body: Data(#"{"outcome":"refused","because":"It already runs on OpenAI."}"#.utf8)) == ("It already runs on OpenAI.", false), "refused: its reason")
check(Board.providerSwitchResult(status: 0, body: nil) == (Board.switchUnknown, false), "no answer: never said to have switched, and never that nothing was (review 3)")
check(!Board.switchUnknown.contains("nothing was switched"), "the no-answer line claims neither")
check(Board.providerSwitchResult(status: 502, body: Data("<html>bad gateway</html>".utf8)) == (Board.switchUnknown, false), "a relay's page: cannot tell either")
check(Board.providerSwitchResult(status: 500, body: Data("{}".utf8)) == (Board.switchUnknown, false), "a 500 with no words: cannot tell")
check(Board.providerSwitchResult(status: 400, body: Data("{}".utf8)) == ("That did not work, so nothing was switched.", false), "CONTROL: a refusal with no words: nothing was switched (the route refuses before any write)")
check(boardPage.isEmpty == false && (try! String(contentsOf: repo.appendingPathComponent("server.js"), encoding: .utf8)).contains("sendJson(res, 400, { outcome: 'refused', because: wrote.because });"), "the route's refusal is a 400 before the restart still")
check(Board.providerSwitchLanded(status: 200, body: Data(#"{"outcome":"changed","provider":"openai"}"#.utf8)) == "openai" && Board.providerSwitchLanded(status: 200, body: Data(#"{"outcome":"partial","provider":"openai","restarted":true}"#.utf8)) == "openai", "where it is starting: changed, or a partial that restarted")
check(Board.providerSwitchLanded(status: 200, body: Data(#"{"outcome":"partial","provider":"openai"}"#.utf8)) == nil, "a switch saved but not started is moving nowhere (review 6)")
check(Board.providerSwitchLanded(status: 400, body: Data(#"{"outcome":"refused","provider":"openai"}"#.utf8)) == nil, "CONTROL: a refusal landed nowhere")
check(Board.switchTargets(onClaude, accounts: rows, landed: "openai") == [.anthropic, .alibaba], "after a switch, before status catches up: offered from where it landed (review 3)")
check(Board.providerSwitchResult(status: 200, body: Data("{}".utf8)).ok == false, "CONTROL: a 200 without outcome changed is not a switch")
let crossNote = Board.switchNote(from: "anthropic", to: .openai, name: "Cleo")
check(crossNote == "Cleo keeps its name, its face, its instructions and its files, and restarts. Its conversation does not come across: OpenAI cannot read Claude\u{2019}s history. Its saved notes are copied into its folder; anything it only remembers from talking is lost.", "Claude to OpenAI: the conversation does not come across, said before the switch")
check(Board.switchNote(from: "openai", to: .anthropic, name: "Cleo").contains("Any notes in its folder stay there") && Board.switchNote(from: "google", to: .openai, name: "Cleo").contains("does not come across"), "back to Claude, and between two that are not Claude Code")
check(Board.switchNote(from: "openai", to: .alibaba, name: "Cleo") == "Cleo keeps its name, its face, its instructions, its files, and everything it has done; its past stays readable. It restarts, so this conversation ends, as it does on any restart.", "OpenAI to Qwen: the board's within-family words, the conversation ends as on any restart (review 2)")
check(boardPage.contains("' keeps its name, its face, its instructions, its files, and everything it has done; its past stays readable. '") && boardPage.contains("'It restarts, so this conversation ends, as it does on any restart. '"), "the board's within-family words still")
check(Board.providerWord("antigravity") == "Gemini (Google subscription)" && Board.providerWord("glm") == "Z.ai GLM" && boardPage.contains("if (p === 'glm') return 'Z.ai GLM';") && boardPage.contains("if (p === 'antigravity') return 'Gemini (Google subscription)';"), "the board's switchKeyedWord for a from-side word (review 2)")
check(Board.switchNote(from: "glm", to: .openai, name: "Cleo").contains("OpenAI cannot read Z.ai GLM\u{2019}s history"), "the word reaches the note")
// kosmos#10831: the switch menu's OpenAI row is the board's d-provider option word, not the runner's name.
let dProvider = boardPage.components(separatedBy: "<select id=\"d-provider\"").dropFirst().first?.components(separatedBy: "</select>").first ?? ""
check(!dProvider.isEmpty && Board.SwitchProvider.openai.label == "OpenAI (ChatGPT)" && dProvider.contains("<option value=\"openai\">" + Board.SwitchProvider.openai.label + "</option>") && !Board.SwitchProvider.allCases.contains { $0.label.contains("Codex") }, "the OpenAI switch row says ChatGPT, as the board's d-provider menu does")
check(Board.SwitchProvider.anthropic.titleWord == "Anthropic" && Board.SwitchProvider.openai.titleWord == "OpenAI" && boardPage.contains("const label = toOpenai ? 'OpenAI' : (toOther || toAgy) ? switchKeyedWord(sel.value) : 'Anthropic';"), "the dialog title names the company, as the board's (review 2)")
let twins = Board.parseSwitchAccounts(Data(#"{"accounts":[{"provider":"openai","dir":"/o/a","name":"Work","email":"a@x"},{"provider":"openai","dir":"/o/b","name":" work ","keyTail":"BB12"},{"provider":"openai","dir":"/o/c","name":"Home","connection":{"state":"unknown"}}]}"#.utf8))!
let twinLabels = Board.switchAccounts(twins, for: .openai).map(\.label)
check(twinLabels == ["Work (a@x)", "work (API key ending BB12)", "Home (could not check just now)"], "two names that read alike are told apart, a name is trimmed, and an unknown check says so (review 2)")
check(Set(twinLabels.map { $0.lowercased() }).count == twinLabels.count, "no two rows read alike")
let samey = Board.parseSwitchAccounts(Data(#"{"accounts":[{"provider":"openai","dir":"/a/.codex","name":"Work","email":"w@x"},{"provider":"openai","dir":"/b/.codex","name":"Work","email":"w@x"}]}"#.utf8))!
let sameyLabels = Board.switchAccounts(samey, for: .openai).map(\.label)
check(sameyLabels == ["Work (/a/.codex)", "Work (/b/.codex)"], "one email, folders named alike: the whole folder tells them apart (review 3)")
check(boardPage.contains("return shown + ' keeps its name, its face, its instructions and its files, and restarts. '") && boardPage.contains("'Its conversation does not come across: ' + toWord + ' cannot read ' + fromWord + '’s history. '")
      && boardPage.contains("'Its saved notes are copied into its folder; anything it only remembers from talking is lost.'"), "the board's switchFamilyNote words still")
check(boardPage.contains("const runnerOf = (p) => (p === 'alibaba' ? 'openai' : p);"), "the board's switchCrossesFamily still")

section("switch menu logos (kosmos#8635)")
// An agent ON each provider, as /api/status sends it, so the menu's logo is the one Runs on would draw after the switch.
let onEach: [Board.SwitchProvider: String] = [.anthropic: #""runner":"""#, .openai: #""runner":"codex""#, .google: #""runner":"gemini""#,
                                              .xai: #""runner":"grok""#, .alibaba: #""runner":"codex","account":{"provider":"alibaba"}"#]
for p in Board.SwitchProvider.allCases {
    let d = det(onEach[p]!)
    check(Board.providerOf(d) == p.rawValue, "\(p.rawValue): the fixture is an agent on it")
    check(Board.runnerMark(d) == p.mark, "\(p.rawValue): the menu's logo is Runs on's (\(p.mark))")
    let asset = repo.appendingPathComponent("ios/Kosmos/Assets.xcassets/\(p.mark).imageset/Contents.json")
    check(FileManager.default.fileExists(atPath: asset.path), "\(p.rawValue): \(p.mark) is in the app's assets")
}
check(!FileManager.default.fileExists(atPath: repo.appendingPathComponent("ios/Kosmos/Assets.xcassets/MarkNobody.imageset/Contents.json").path), "CONTROL: a missing asset is seen as missing")

print("")
// kosmos#7842: only an answer that says what the thing is now (200, 404) replaces a value shown.
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(400, #"{"error":"bad request"}"#))) == ("Old text", nil), "a 400 is about the request: it keeps what was shown")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(422, #"{"error":"busy"}"#))) == ("Old text", nil), "a 422 keeps it too")
check(Board.profileNext(shown: nil, read: Board.instructionsRead(answer(400, #"{"error":"bad request"}"#))) == (nil, "Bad request."), "CONTROL: with nothing shown, a 400 says the board's words")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(409, #"{"error":"busy"}"#))) == ("Old text", nil), "a 409 keeps it")
check(Board.profileNext(shown: "Old text", read: Board.instructionsRead(answer(404, #"{"error":"no such agent"}"#))) == (nil, "No such agent."), "CONTROL: a 404 replaces what was shown")

section("restart (kosmos#8955)")
func j(_ s: String) -> Data { Data(s.utf8) }
// The cost line: only an earned clear says nothing is held (restartCost).
let holding = Board.parseCommitments(["state": "holding", "commitments": ["Ship the deck", ["text": "Reply to Dana"]]])
check(holding?.items == ["Ship the deck", "Reply to Dana"], "a list of strings and {text}")
check(Board.restartCost("Cleo", holding).small == "Cleo is part way through 2 things. Restarting ends them, and they will not be picked up again.", "holding two")
check(Board.restartCost("Cleo", Board.parseCommitments(["state": "holding", "commitments": ["One"]])).small.hasPrefix("Cleo is part way through one thing."), "holding one")
check(Board.restartCost("Cleo", Board.parseCommitments(["state": "clear", "commitments": []])) == ("Cleo is not part way through anything.", []), "an earned clear")
check(Board.restartCost("Cleo", Board.parseCommitments(["state": "clear", "commitments": "none"])).small.hasPrefix("We cannot tell what Cleo is part way through"), "CONTROL: clear on a malformed list is not believed")
check(Board.restartCost("Cleo", nil).small == "We cannot tell what Cleo is part way through, because we have not heard from them. Restarting ends anything they had in flight.", "no record: unknown, the board's fallback reason")
check(Board.restartCost("Cleo", Board.parseCommitments(["state": "unknown", "commitments": ["Old"], "because": "it last said so 40 minutes ago"])) == ("We cannot tell what Cleo is part way through, because it last said so 40 minutes ago. Restarting ends anything they had in flight.", ["Old"]), "stale: the engine's reason, and the old list still shown")
check(Board.restartMessage("Cleo", Board.parseCommitments(["state": "holding", "commitments": ["One"]])) == "Cleo is part way through one thing. Restarting ends them, and they will not be picked up again.\n\u{2022} One\n\n" + Board.restartForgets, "the dialog: the cost, its list, then the line true of every restart")
check(boardPage.contains(">" + Board.restartForgets + "</p>"), "the board's rst-cost still says it")
check(Board.restartLabel("   ") == "Restart: stop and start it" && Board.restartLabel(" Cleo ") == "Restart: stop and start Cleo", "a blank name reads it, as the board trims")
let agentRow = Board.parseAgents(j(#"{"agents":[{"sessionName":"cleo","name":"Cleo","state":"idle","isAgentSession":true,"isNamedOurs":true,"commitments":{"state":"clear","commitments":[]}}]}"#))?.first
check(agentRow?.commitments == Board.Commitments(state: "clear", items: [], because: nil), "/api/status carries it onto the agent")
for w in ["is part way through ", ". Restarting ends them, and they will not be picked up again.", " is not part way through anything.", "'We cannot tell what ' + shown + ' is part way through, because '", "'. Restarting ends anything they had in flight.'", "|| 'we have not heard from them'", "'Restart: stop and start ' + (n || 'it')", "('Restart ' + shown + '?')", "go.textContent = 'Restart ' + shown;", ">Leave it running</button>"] {
    check(boardPage.contains(w), "the board still says: \(w)")
}
// The request and what came back (restartTook, restartFailureLine).
let rr = Board.restartRequest(mac: mac, session: "cleo")
check(rr?.httpMethod == "POST" && rr?.url?.path == "/api/agent/cleo/restart" && rr?.httpBody == j("{}"), "POST .../restart with an empty body")
check(Board.restartRequest(mac: mac, session: "../x") == nil, "CONTROL: a name the link cannot carry sends nothing")
check(Board.restartResult(status: 200, body: j(#"{"outcome":"restarted","steps":[]}"#)) == (true, nil), "restarted: it took")
check(Board.restartResult(status: 200, body: j(#"{"outcome":"partial","because":"we could not close its window","steps":[{"label":"closed its window","ok":false},{"label":"checked the job","ok":true}]}"#)) == (false, "We could not close its window. What failed: closed its window. What worked: checked the job."), "a 200 PARTIAL is not a restart, and both lists are said")
check(Board.restartResult(status: 400, body: j(#"{"outcome":"refused","steps":[],"because":"cleo was removed, so it is not restarted; put it back from the board first"}"#)).sentence == "Cleo was removed, so it is not restarted; put it back from the board first.", "a refusal: the engine's reason")
check(Board.restartResult(status: 500, body: j(#"{"error":"we could not restart this agent"}"#)) == (false, "We could not restart this agent."), "a thrown restart: its error")
check(Board.restartResult(status: 0, body: nil) == (false, "We could not reach Kosmos to restart them."), "no answer: the board's words")
check(Board.restartResult(status: 403, body: j(#"{"error":"sign in"}"#)) == (false, Board.phoneShutOut), "a 403 without an outcome: the phone was not let in, never the gate's words")
check(boardPage.contains("'We could not reach Kosmos to restart them.'") && boardPage.contains("return Boolean(ok && out && out.outcome === 'restarted');"), "the board still says so, and still takes only restarted")
// The wait (restartReadyWait): ready only after seeing it not ready.
func ag(_ state: String, seen: Bool = true) -> Board.Agent { var a = Board.Agent(session: "cleo", name: "Cleo", role: nil, state: state, task: nil, needsYou: false); a.boardSeesIt = seen; return a }
var saw = false
check(Board.readyStep(ag("idle"), sawUnready: &saw) == false && saw == false, "a first look showing it idle is the old session: not ready")
check(Board.readyStep(ag("restarting"), sawUnready: &saw) == false && saw == true, "restarting: not ready, and now the gap was seen")
check(Board.readyStep(ag("idle"), sawUnready: &saw) == true, "then idle: ready")
var saw2 = false
check(Board.readyStep(nil, sawUnready: &saw2) == false && saw2 && Board.readyStep(ag("working", seen: false), sawUnready: &saw2) == false, "gone, or not yet seen: not ready")
check(Board.restartReadyWindow == 30 && Board.restartReadyPoll == 2 && boardPage.contains("let RESTART_READY_WINDOW_MS = 30000;") && boardPage.contains("let RESTART_READY_POLL_MS = 2000;"), "the board's 30 s and 2 s")
check(boardPage.contains("return boardCanSeeIt(a) && a.state !== 'restarting';") && boardPage.contains("if (sawUnready) return true;"), "the board's ready rule still")
// The wake hello.
let wh = Board.wakeHelloRequest(mac: mac, session: "cleo")
let whBody = wh?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(wh?.url?.path == "/api/agent/cleo/thread" && whBody?["text"] as? String == "hello" && whBody?["automatic"] as? Bool == true, "hello, automatic, to its thread")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"state":"placed"}}"#)) == Board.restartSaidHello, "placed: said hello")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"state":"recorded"}}"#)) == Board.restartManual, "recorded is not placed: the person says hello")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"state":"could_not","held":true,"heldBy":"menu"}}"#)) == Board.restartManual + " It is waiting for an answer on its screen, so Kosmos sent nothing; answer it in its window first.", "held by a menu: why")
// The engine's sign-in hold is heldBy limit with heldFor signin (engine/chat.js): sign-in wins, as on the board.
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"limit","heldFor":"signin"}}"#)).hasSuffix("It is signed out, so Kosmos sent nothing. Sign it in again first."), "held for sign-in, in the engine's shape")
let nowT = Board.isoDate("2026-11-23T20:00:00Z")!
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"limit","limitReset":"2026-11-23T19:00:00Z"}}"#), now: nowT).hasSuffix(" Its usage has reset, but its limit screen is still up, so Kosmos sent nothing; answer it in its window first."), "a limit past its reset: the screen is still up")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"limit","limitReset":"2026-11-23T21:00:00Z"}}"#), now: nowT).hasSuffix(" It is out of usage, so Kosmos sent nothing."), "a limit before its reset: out of usage")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"limit"}}"#), now: nowT).hasSuffix(" It is out of usage, so Kosmos sent nothing."), "a limit with no reset: out of usage")
let heldSrc = boardPage.range(of: "function wakeHeldLine").map { String(boardPage[$0.lowerBound...].prefix(4000)) } ?? ""
let signinAt = heldSrc.range(of: "delivery.heldFor === 'signin'")?.lowerBound
let limitAt = heldSrc.range(of: "delivery.heldBy === 'limit'")?.lowerBound
check(signinAt != nil && limitAt != nil && signinAt! < limitAt!, "the board still checks sign-in before the limit")
check(boardPage.contains("' Its usage has reset, but its limit screen is still up, so Kosmos sent nothing; answer it in its window first.'"), "the board still says the reset line")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true}}"#)).hasSuffix("This computer\u{2019}s shared Google quota is out, so Kosmos sent nothing."), "held, no reason: the quota line, untimed")
check(Board.wakeLine(status: 0, body: nil) == Board.restartManual, "no answer: the person says hello")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"cap"}}"#)) == Board.restartManual + " The Gemini subscription agents on this computer are at the limit you set for working at once, so Kosmos sent nothing.", "held by the cap")
check(Board.wakeLine(status: 200, body: j(#"{"delivery":{"held":true,"heldBy":"input"}}"#)) == Board.restartManual + " Its input box holds text that has not been sent, so Kosmos sent nothing; send or clear that in its window first.", "held by unsent text")
for w in ["'Restarted, and said hello to wake them. Say hello when you want to talk to them.'", "'Restarted. You will need to say ‘hello’ to wake them.'", "showNote('Restarted. Waking them…');", "' It is waiting for an answer on its screen, so Kosmos sent nothing; answer it in its window first.'", "' Its input box holds text that has not been sent, so Kosmos sent nothing; send or clear that in its window first.'", "' It is signed out, so Kosmos sent nothing. Sign it in again first.'", "' It is out of usage, so Kosmos sent nothing.'", "\"This computer's shared Google quota is out, so Kosmos sent nothing.\"", "' The Gemini subscription agents on this computer are at the limit you set for working at once, so Kosmos sent nothing.'", "body: JSON.stringify({ text: 'hello', automatic: true })"] {
    check(boardPage.contains(w), "the board still says: \(w.prefix(60))")
}

section("remove (kosmos#8955)")
let planOK = #"{"ok":true,"label":"Cleo","question":"Remove Cleo from this computer?","reassurance":"You can put Cleo back.","hint":"Stops it and keeps its files.","loses":["its session"],"keeps":["its files"]}"#
guard case .can(let ask)? = Optional(Board.removalPlan(status: 200, body: j(planOK), session: "cleo")) else { fatalError("plan") }
check(ask.question == "Remove Cleo from this computer?" && ask.hint == "Stops it and keeps its files." && Board.removeGo(ask) == "Remove Cleo" && Board.removeKeep(ask) == "Leave Cleo running", "a plan: the engine's words, and answers that name it")
check(Board.removeMessage(ask) == "You can put Cleo back.\n\nLoses: its session\nKeeps: its files", "Loses and Keeps, when both have something")
var half = ask; half.keeps = []
check(Board.removeMessage(half) == "You can put Cleo back.", "CONTROL: one list empty: neither shown (rm-cols)")
if case .can(let a2) = Board.removalPlan(status: 200, body: j(#"{"ok":true,"question":"Q"}"#), session: "cleo") { check(a2.label == "cleo", "no label: the session name") } else { check(false, "no label: still a plan") }
check(Board.removalPlan(status: 400, body: j(#"{"ok":false,"because":"we cannot tie this session to cleo","untied":true}"#), session: "cleo") == .cannot(because: "We cannot tie this session to cleo.", untied: true), "untied: the reason, and the board keeps the override")
check(Board.removalPlan(status: 400, body: j(#"{"ok":false}"#), session: "cleo") == .cannot(because: "We cannot remove this agent right now.", untied: false), "a refusal with no reason: the board's fallback")
check(Board.removalPlan(status: 500, body: j(#"{"error":"we could not work out whether this agent can be removed"}"#), session: "cleo") == .unreached, "a 5xx is not a fact about the agent")
check(Board.removalPlan(status: 200, body: j("<html>"), session: "cleo") == .unreached && Board.removalPlan(status: 0, body: nil, session: "cleo") == .unreached, "unparsed or no answer: unreached")
check(Board.removalPlan(status: 403, body: j(#"{"error":"sign in"}"#), session: "cleo") == .cannot(because: Board.phoneShutOut, untied: false), "the phone not let in: the phone's sentence, never the gate's")
check(Board.removalPlanRequest(mac: mac, session: "cleo")?.url?.path == "/api/agent/cleo/removal" && Board.removalPlanRequest(mac: mac, session: "cleo")?.httpMethod == "GET", "GET .../removal")
let del = Board.removeRequest(mac: mac, session: "cleo")
check(del?.httpMethod == "DELETE" && del?.url?.path == "/api/agent/cleo/removal" && del?.url?.query == nil, "DELETE .../removal, never ?force")
check(Board.removeResult(status: 200, body: j(#"{"outcome":"removed"}"#)) == .removed, "removed")
check(Board.removeResult(status: 200, body: j(#"{"outcome":"partial","because":"we stopped it starting again but could not end its session"}"#)) == .partial("We stopped it starting again but could not end its session."), "partial is not success")
check(Board.removeResult(status: 400, body: j(#"{"outcome":"refused","because":"it is already removed"}"#)) == .refused("It is already removed."), "refused: the reason")
check(Board.removeResult(status: 500, body: j(#"{"error":"the removal failed partway and we cannot tell you how far it got"}"#)) == .refused("The removal failed partway and we cannot tell you how far it got."), "thrown: its error, never 'nothing happened'")
check(Board.removeResult(status: 200, body: j("{}")) == .removed, "a 200 with no outcome is the board's success too")
check(Board.removeResult(status: 502, body: j("<html>Bad gateway</html>")) == .refused(Board.removeUnanswered) && Board.removeResult(status: 504, body: nil) == .refused(Board.removeUnanswered), "a 5xx from in between: cannot tell, never 'could not remove it'")
check(Board.restartResult(status: 502, body: j("<html>Bad gateway</html>")) == (false, "We could not reach Kosmos to restart them."), "a restart's 5xx from in between: could not reach, not a refusal")
check(Board.restartResult(status: 500, body: j(#"{"error":"we could not restart this agent"}"#)).sentence == "We could not restart this agent.", "CONTROL: the engine's own 500 keeps its words")
let canPlan = Board.RemovalPlan.can(Board.RemovalAsk(question: "Q", reassurance: "R", label: "Cleo", hint: "", loses: [], keeps: []))
check(Board.removalNext(shown: canPlan, read: .unreached) == nil, "an unanswered read keeps a removable plan shown")
check(Board.removalNext(shown: nil, read: .unreached) == .unreached && Board.removalNext(shown: .cannot(because: "X.", untied: false), read: .unreached) == .unreached, "with nothing removable shown, unreached is shown")
check(Board.removalNext(shown: canPlan, read: .cannot(because: "X.", untied: false)) == .cannot(because: "X.", untied: false), "a refusal replaces a removable plan")
check(Board.removeResult(status: 0, body: nil) == .refused("We could not reach your computer, so we cannot tell you whether it was removed."), "no answer: never says nothing was removed")
check(boardPage.contains("'We could not reach the board, so we cannot tell you whether it was removed. ('"), "the board's rm-go still says it cannot tell")
check(Board.removeResult(status: 403, body: j(#"{"error":"sign in"}"#)) == .refused(Board.phoneShutOut), "a gate's 403 with words: the phone's sentence, never the gate's")
check(Board.removeResult(status: 403, body: j(#"{"error":"only the person can force a removal; ask them to remove it from the board"}"#)) == .refused(Board.phoneShutOut), "any 403 without an outcome is a shut-out")
for w in ["'We cannot remove this agent right now.'", ">Remove this agent…</button>", "'Remove ' + shown;", "keep.textContent = 'Leave ' + shown + ' running';", "<h3 class=\"rm-colhead\">Loses</h3>", "<h3 class=\"rm-colhead\">Keeps</h3>", "|| 'we could not remove it, and we cannot tell you why'", "if (done.outcome === 'partial') {", "cols.hidden = !((ask.loses || []).length && (ask.keeps || []).length);"] {
    check(boardPage.contains(w), "the board still says: \(w.prefix(60))")
}
check(Board.removedLine("Cleo") == "Removed. Cleo has left your board." && !Board.removedLine("Cleo").contains("back"), "removed: never promises putting it back (a jobless agent cannot be)")
let removeJs = (try? String(contentsOf: repo.appendingPathComponent("engine/remove.js"), encoding: .utf8)) ?? ""
check(removeJs.contains("so Kosmos cannot start it again for you"), "the engine still has the jobless arm that makes that promise false")
let infoView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/AgentInfoView.swift"), encoding: .utf8)) ?? ""
check(!infoView.contains("restart it, or remove it."), "the board row no longer promises restart and remove")
check(infoView.components(separatedBy: "guard current() else { superseded(); return }").count - 1 == 4 && !infoView.contains("guard current() else { return }"), "every way out of a superseded restart lets go of this page's hold")
check(infoView.components(separatedBy: ".disabled(switching || actionsHeld)").count - 1 == 3 && infoView.contains(".disabled(switching || openaiModelsLoading || actionsHeld)")
      && infoView.components(separatedBy: ".disabled(saving || details == nil || actionsHeld)").count - 1 == 2 && infoView.contains(".disabled(saving || actionsHeld ||")
      && infoView.components(separatedBy: ".disabled(freshBusy || switching || saving || actionsHeld)").count - 1 == 4, "a restart or removal under way holds every other control on the page")
check(Board.boardOnlyFooter.contains("taking off a card Kosmos cannot tie to its agent") && Board.boardOnlyFooter.contains("setting up an agent that has no way to start on its own"), "the board row names the untied clear-off and the set-up offer it keeps")
check(Board.removalPlan(status: 403, body: j("<html>sign in</html>"), session: "cleo") == .cannot(because: Board.phoneShutOut, untied: false) && Board.removalPlan(status: 401, body: nil, session: "cleo") == .cannot(because: Board.phoneShutOut, untied: false), "a shut-out with no JSON body still says the phone was not let in")
check(infoView.contains("guard mine == removalLoad, !removed, !removeBusy else { return }"), "a plan read that lands during a removal is dropped")
check(infoView.contains("Text(Board.boardOnlyFooter)") && infoView.contains("removeSection") && infoView.contains("Board.restartLabel(live.name)"), "the page draws Restart, Remove and the new footer")

section("write a handoff, then restart (kosmos#11536)")
let ha = Board.handoffAskRequest(mac: mac, session: "cleo"), hp = Board.handoffPickupRequest(mac: mac, session: "cleo")
let hs = Board.handoffStatusRequest(mac: mac, session: "cleo", baseline: "1766160123456.789")
check(ha?.httpMethod == "POST" && ha?.url?.path == "/api/agent/cleo/handoff-restart/ask" && hp?.httpMethod == "POST" && hp?.url?.path == "/api/agent/cleo/handoff-restart/pickup", "asks, and points, with a POST")
check(hs?.httpMethod == "GET" && hs?.url?.path == "/api/agent/cleo/handoff-restart/status" && hs?.url?.query == "baseline=1766160123456.789", "looks with the baseline it was given")
check(Board.handoffAskRequest(mac: mac, session: "../x") == nil && Board.handoffStatusRequest(mac: mac, session: "../x", baseline: "") == nil && Board.handoffPickupRequest(mac: mac, session: "../x") == nil, "CONTROL: a name the link cannot carry sends nothing")
func asked(_ status: Int, _ s: String?) -> (ask: Board.HandoffAsk?, sentence: String?) { Board.handoffAsked("Cleo", status: status, body: s.map(j)) }
func placed(_ baseline: String) -> Board.HandoffAsk? { asked(200, #"{"delivery":{"state":"placed"},"handoffPath":"/h/cleo.md","baseline":\#(baseline)}"#).ask }
check(placed(#""""#) == Board.HandoffAsk(baseline: "", path: "/h/cleo.md"), "no file yet: the empty baseline goes back as it came")
// The time must survive the trip: rounded down by any amount, the OLD handoff reads as new and nothing is saved.
for t in ["1766160123456.789", "1766160123456.7891", "1766160123456.1235", "1766160000000", "1734567890123.4567", "1766160123456.0002", "0"] {
    let back = placed(t)?.baseline ?? "none"
    check(back == t, "the time \(t) goes back digit for digit: \(back)")
}
for bad in ["null", "-1", "true", #""17""#, "{}", "1e300"] { check(placed(bad) == nil, "a baseline of \(bad) waits for nothing, never as no file") }
check(asked(200, #"{"delivery":{"state":"placed"},"handoffPath":"/h/cleo.md"}"#) == (nil, Board.handoffNotWritten("Cleo", checked: false)), "a missing baseline waits for nothing, and never says it was not asked")
check(asked(200, #"{"delivery":{"state":"placed","because":"it said \"baseline\":5,"},"handoffPath":"/h/cleo.md","baseline":7.25}"#).ask?.baseline == "7.25", "words quoted inside the answer are not its baseline")
check(asked(200, #"{"delivery":{"state":"unconfirmed"},"baseline":""}"#) == (nil, "We could not ask Cleo to write a handoff. You can Restart without one, or leave it running. If it has stopped work, tell it to carry on."), "an unconfirmed ask is not an ask, and may have landed")
check(asked(409, #"{"delivery":{"state":"could_not","because":"it is at a question"},"baseline":""}"#).sentence == "We could not ask Cleo to write a handoff (it is at a question). You can Restart without one, or leave it running.", "a refused delivery: its reason, never not running")
check(asked(409, #"{"error":"this agent is not running"}"#).sentence == "Cleo is not running, so there is no session to write a handoff. You can Restart without one, or leave it running.", "no session")
check(asked(409, #"{"error":"x","because":"unreadable","retry":true}"#).sentence == "Kosmos could not check which agents are running, so it did not ask Cleo for a handoff. Try again in a moment.", "an unreadable roster is not a stopped agent")
check(asked(0, nil).sentence == "We could not reach Kosmos to ask Cleo for a handoff. You can Restart without one, or leave it running. If it has stopped work, tell it to carry on." && asked(403, "<html>").sentence == Board.phoneShutOut && asked(404, "<html>").sentence?.hasPrefix("We could not ask Cleo") == true, "no answer, not let in, and a board too old to know the route")
check(Board.handoffFresh(status: 200, body: j(#"{"fresh":true}"#)) == true && Board.handoffFresh(status: 200, body: j(#"{"fresh":false}"#)) == false && Board.handoffFresh(status: 409, body: j(#"{"fresh":true}"#)) == nil && Board.handoffFresh(status: 200, body: j("<html>")) == nil, "only the computer's own yes is a yes")
func step(_ fresh: Bool?, _ waited: TimeInterval, _ missed: Int = 0) -> Board.HandoffStep { Board.handoffStep(fresh: fresh, waited: waited, missed: missed) }
check(step(false, 3) == .keepWaiting && step(nil, 119, 40) == .keepWaiting && step(false, 120) == .gaveUp, "waits two minutes, then asks the person")
check(step(nil, 500, 1) == .keepWaiting && step(nil, 500, 4) == .keepWaiting && step(nil, 500, 5) == .gaveUp, "a phone waking up after the two minutes misses a few looks before it gives up")
check(step(true, 3) == .restart && step(true, 123) == .restart && step(true, 3600) == .tooLate, "written: restart; first seen an hour later, after the phone was put away: restart nothing")
check([Board.handoffNotWritten("Cleo", checked: true), Board.handoffNotWritten("Cleo", checked: false), Board.handoffTooLate("Cleo", "/h/cleo.md"), Board.handoffLeft("Cleo"), Board.handoffRestartFailed("Cleo", "/h/cleo.md"), Board.handoffRestartRefused("No.", "/h/cleo.md")].allSatisfy { $0.contains("tell it to carry on") }, "every ending that leaves an asked agent running says to tell it to carry on")
check(Board.handoffNotWritten("Cleo", checked: true) == "Cleo has not finished its handoff yet. Restart anyway (its progress may be lost), or leave it running and tell it to carry on?" && !Board.handoffNotWritten("Cleo", checked: false).contains("has not finished"), "with no look answered, it does not claim the handoff is unfinished")
func pick(_ status: Int, _ s: String) -> String { Board.pickupLine("/h/cleo.md", status: status, body: j(s)) }
check(pick(200, #"{"delivery":{"state":"placed"}}"#) == "Restarted, and pointed the fresh session at its handoff to pick up where it left off.", "pointed, when placed")
check(pick(200, #"{"delivery":{"state":"unconfirmed"}}"#) == "Restarted. When it is back, tell it to read its handoff at /h/cleo.md." && pick(500, "{}") == Board.handoffManual("/h/cleo.md") && pick(409, #"{"delivery":{"state":"placed"}}"#) == Board.handoffManual("/h/cleo.md"), "not placed: the person is told where it is")
check(pick(409, #"{"delivery":{"state":"could_not","held":true,"heldBy":"menu"}}"#) == Board.handoffManual("/h/cleo.md") + " It is waiting for an answer on its screen, so Kosmos sent nothing; answer it in its window first.", "held, a 409: why")
check(Board.handoffManual("") == "Restarted. When it is back, tell it to read its handoff.", "no path: no gap in the sentence")
for w in [">" + Board.handoffGo + "</button>", "let HANDOFF_WAIT_MS = 120000;", "let HANDOFF_POLL_MS = 3000;", "'Asking ' + shown + ' to write a handoff\u{2026}'", "shown + ' is writing its handoff\u{2026}'",
          "' has not finished its handoff yet. Restart anyway (its progress may be lost), or leave it running?'", "'We could not reach Kosmos to ask ' + shown + ' for a handoff. You can Restart without one, or leave it running.'",
          "'Kosmos could not check which agents are running, so it did not ask ' + shown + ' for a handoff. Try again in a moment.'", "' is not running, so there is no session to write a handoff. You can Restart without one, or leave it running.'",
          "'We could not ask ' + shown + ' to write a handoff' + because + '. You can Restart without one, or leave it running.'", "'The handoff was written, but we could not reach Kosmos to restart ' + shown + '. Try Restart again.'",
          "'" + Board.handoffPointing + "'", "'" + Board.handoffPointed + "'", "'Restarted. When it is back, tell it to read its handoff at ' + ask.handoffPath + '.'"] {
    check(boardPage.contains(w), "the board still says: \(w)")
}
check(!Board.boardOnlyFooter.contains("handoff"), "the board row no longer sends people there for a handoff")
let startAt = infoView.range(of: "let began = Date()"), sendAt = infoView.range(of: "Board.handoffAskRequest(mac: $0, session: session)")
check(startAt != nil && sendAt != nil && startAt!.lowerBound < sendAt!.lowerBound && infoView.components(separatedBy: "let began = Date()").count == 2, "the wait is timed from before the ask, so an ask answered an hour later is late too")
let askAt = infoView.range(of: "Button(Board.handoffGo) { Task { await handoffThenRestart() } }"), goAt = infoView.range(of: "Button(Board.restartGo(live.name)) { Task { await restart() } }")
check(askAt != nil && goAt != nil && askAt!.lowerBound < goAt!.lowerBound, "the dialog offers the handoff first, then the plain restart")
check(infoView.contains(".onDisappear { if handoffWaiting != nil { leaveHandoff() } else { keepAwake(false) } }") && infoView.contains("restartBusy || handoffWaiting != nil || removeBusy || removed"), "leaving the page ends the wait, and the wait holds the page's other controls")
check(infoView.contains(".onChange(of: handoffWaiting != nil || pointing) { waiting in keepAwake(waiting) }") && infoView.contains("defer { pointing = false }") && infoView.contains("isIdleTimerDisabled = !AgentInfoView.awake.isEmpty") && infoView.contains("keepAwake(false)"), "the phone does not lock itself while any page waits, and may again after")
check(Board.handoffRestartUnknown("Cleo", "/h/cleo.md") == "The handoff was written, but Kosmos did not say whether Cleo restarted. If it did, tell it to read its handoff at /h/cleo.md. If not, try Restart again first." && infoView.contains("handoff.map { Board.handoffRestartLine(shown, $0.path, status: res?.1.statusCode ?? 0, body: res?.0) } ?? why"), "a restart that gave no answer is not called failed, and the handoff is not lost")
func afterHandoff(_ status: Int, _ s: String?) -> String { Board.handoffRestartLine("Cleo", "/h/cleo.md", status: status, body: s.map(j)) }
check(afterHandoff(0, nil) == Board.handoffRestartUnknown("Cleo", "/h/cleo.md") && afterHandoff(504, "<html>") == Board.handoffRestartUnknown("Cleo", "/h/cleo.md"), "silence, or a gateway that gave up, leaves the restart unknown")
check(afterHandoff(403, "<html>") == Board.handoffRestartRefused(Board.phoneShutOut, "/h/cleo.md") && afterHandoff(500, #"{"outcome":"refused","because":"x"}"#).hasSuffix("tell it to carry on."), "a refusal is a refusal, and says what the agent needs")
let halfDone = afterHandoff(200, #"{"outcome":"partial","because":"we closed Cleo's window but could not start it again."}"#)
check(halfDone.hasSuffix(" Once it has restarted, tell it to read its handoff at /h/cleo.md.") && !halfDone.contains("leave it running") && !halfDone.contains("carry on"), "a half-finished restart never says the agent is running, and says where the handoff is")
check([afterHandoff(0, nil), afterHandoff(403, "<html>"), halfDone, Board.handoffRestartFailed("Cleo", "/h/cleo.md"), Board.handoffTooLate("Cleo", "/h/cleo.md")].allSatisfy { $0.contains(" at /h/cleo.md") } && Board.handoffRestartFailed("Cleo", "").contains("read its handoff. If"), "every ending after a written handoff says where it is, when known")
check(asked(504, "<html>").sentence == asked(0, nil).sentence && asked(500, #"{"error":"x"}"#).sentence != asked(0, nil).sentence, "a gateway that gave up on the ask is no answer, so the agent may have been asked")
check(infoView.contains("publisher(for: AgentInfoView.boardCovers)) { _ in if handoffWaiting != nil { leaveHandoff(seen: true) } }") && infoView.contains("if !seen { AgentInfoView.unseen[w.key] = (Board.handoffLeft(live.name), Date()) }") && infoView.components(separatedBy: "keepIfGone(").count == 3 && infoView.contains("AgentInfoView.restartTokens[w.key] == handoffRestarts {") && infoView.contains("AgentInfoView.unseen.removeValue(forKey: restartKey)"), "the board drawn over the page ends the wait, and a closed page's last word is kept for the next one")
check((Board.restartRequest(mac: URL(string: "http://127.0.0.1:1")!, session: "cleo")?.timeoutInterval ?? 0) >= 45, "the phone waits as long as the computer may take to restart")
check(infoView.contains(".disabled(handoffWaiting != nil || pointing)"), "the wait cannot be hidden by another part of the page")
let restartArm = infoView.range(of: "case .restart:"), restartAfter = infoView.range(of: "await restart(after: ask)")
check(restartArm != nil && restartAfter != nil && restartArm!.upperBound < restartAfter!.lowerBound && infoView.components(separatedBy: "restart(after: ").count == 2 && !infoView[restartArm!.upperBound..<restartAfter!.lowerBound].contains("case ."), "the restart after a handoff is made in one place, on a confirmed one only")
check(infoView.contains("AgentInfoView.handoffTokens[key] == mine && AgentInfoView.restartTokens[key] == restarts"), "asking for a handoff does not stop an earlier restart's hello, and any restart ends the wait")
check(infoView.components(separatedBy: "guard wanted() else { letGo(); return }").count - 1 == 3 && infoView.components(separatedBy: "$0.host == host ? Board.handoff").count - 1 == 3 && infoView.contains("guard client.macURL?.host == host else { end(Board.handoffRestartFailed(shown, ask.path)); return }"), "every step checks it is still wanted, and on the computer it began on")

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
