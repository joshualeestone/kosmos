import XCTest

// EXPERIMENT kosmos#9644, never to merge (branch roomcount-exp-9644): the card's room, 200 posts with two tall ones, the box
// tapped and ten sent, with posts drawn traced every 0.2 s from 5 s to 38 s into Documents/trace.txt (KOSMOS_SAMPLE_TRACE=1),
// read after with simctl get_app_container. #8221 batch 1's recipe, for a room. No queries during the run.
final class RoomCountExperimentUITests: XCTestCase {
    func testRoomSendTen() throws {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": "200", "KOSMOS_SAMPLE_ROOM_TALL": "1", "KOSMOS_SAMPLE_TRACE": "1",
                                 "KOSMOS_SAMPLE_ROOM_SAMPLE": "1", "KOSMOS_SAMPLE_ROOM_SENDS": "10"]
        app.launch()
        Thread.sleep(forTimeInterval: 40)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "roomcount-end"; shot.lifetime = .keepAlways; add(shot)
    }
}
