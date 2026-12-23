import XCTest

// Paired simulator tests use two real clients. Each Wi-Fi test uses one
// isolated QA client and a Mac partner that plays the disposable guest.
final class MarsUITests: XCTestCase {
    #if targetEnvironment(simulator)
    private let app = XCUIApplication()
    #else
    private let app = XCUIApplication(bundleIdentifier: "com.dennisling.marstable.qa")
    #endif
    private struct Progress: Decodable {
        let status: String
        let users, revision, seat, generation: Int?
        let type, phase: String?
        let taps: [String]?
        let scores: [Int]?
        let hostAlerts, guestAlerts: Bool?
        let homeReads: [String: Int]?
        let viewReads: [String: Int]?
    }
    private func progress() throws -> Progress {
        let url = URL(string: "http://127.0.0.1:38835/qa")!
        return try JSONDecoder().decode(Progress.self, from: Data(contentsOf: url))
    }

    private func until(_ reason: String, seconds: TimeInterval = 45,
                       _ condition: (Progress) -> Bool) throws -> Progress {
        let deadline = Date().addingTimeInterval(seconds)
        repeat {
            let state = try progress()
            if condition(state) { return state }
            Thread.sleep(forTimeInterval: 0.35)
        } while Date() < deadline
        XCTFail("Timed out waiting for " + reason)
        throw URLError(.timedOut)
    }

    private func control(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    @discardableResult private func find(_ id: String) -> XCUIElement {
        let e = control(id)
        XCTAssertTrue(e.exists || e.waitForExistence(timeout: 12), "Missing control " + id)
        return e
    }

    private func tap(_ id: String) {
        let e = find(id)
        XCTAssertTrue(e.isEnabled || e.wait(for: \.isEnabled, toEqual: true, timeout: 6), "Disabled control " + id)
        if ["turn.submit", "Settings", "Refresh", "Game menu", "game.refresh", "Back to games"].contains(id) {
            XCTAssertTrue(e.isHittable || e.wait(for: \.isHittable, toEqual: true, timeout: 5),
                          "Unreachable control " + id)
        }
        e.tap()
    }

    // The first letter redraws the form, which can lose letters typed faster than a person would.
    private func enter(_ text: String, into field: XCUIElement) {
        field.typeText(String(text.prefix(1)))
        field.typeText(String(text.dropFirst()))
    }

    private func refreshGame() {
        tap("Game menu")
        tap("game.refresh")
        XCTAssertTrue(control("game.menu.title").waitForNonExistence(timeout: 5))
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    // Each XCTest uses its own disposable account. Keep its password only for this test.
    private let disposablePassword = String((0..<20).map { _ in "abcdefghijklmnopqrstuvwxyz".randomElement()! })

    private func authenticate(_ name: String, betaSignup: Bool = false) {
        let username = find("field.Username")
        username.tap()
        let value = username.value as? String ?? ""
        if !value.isEmpty && value != username.placeholderValue {
            // QA names are a single word. Replace the whole word even when
            // a previous interrupted run left the insertion point mid-name.
            username.doubleTap()
            username.typeText(XCUIKeyboardKey.delete.rawValue)
        }
        enter(name + "\n", into: username)
        XCTAssertTrue(username.value as? String == name, "Unexpected QA username")
        let password = find("auth.password")
        password.tap()
        // The signup keyboard can consume this first keystroke to open the
        // strong password sheet. The sign-in keyboard inserts it instead.
        password.typeText("a")
        if app.buttons["GenerateStrongPasswordButton"].waitForExistence(timeout: 2) {
            app.buttons["xmark"].tap()
        }
        // Delete the focus keystroke if it landed, then enter the complete
        // disposable password in both modes. Never log the field contents.
        password.typeText(XCUIKeyboardKey.delete.rawValue)
        password.typeText(disposablePassword)
        XCTAssertTrue((password.value as? String)?.count == disposablePassword.count,
                      "Unexpected secure field length")
        if betaSignup {
            let invite = app.textFields["Invite word"]
            XCTAssertTrue(invite.waitForExistence(timeout: 5))
            invite.tap()
            invite.typeText("test")
        }
        let submit = find("auth.submit")
        XCTAssertTrue(submit.isEnabled || submit.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        if betaSignup {
            app.textFields["Invite word"].typeText("\n")
        } else {
            password.typeText("\n")
        }
        find("lobby.create")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 6))
        // Reused test devices can offer to update their generated password.
        let later = app.buttons["Not Now"]
        if later.waitForExistence(timeout: 2) &&
            (app.buttons["Update"].exists || app.buttons["Save Password"].exists) {
            XCTAssertTrue(later.isHittable || later.wait(for: \.isHittable, toEqual: true, timeout: 2))
            later.tap()
            #if targetEnvironment(simulator)
            // On reused simulators the system sheet can keep intercepting taps
            // after the first dismissal. Only decline a still-visible password sheet.
            if !later.waitForNonExistence(timeout: 2) {
                let sheet = app.sheets.firstMatch
                let decline = sheet.buttons["Not Now"]
                if decline.isHittable && (sheet.buttons["Update"].exists || sheet.buttons["Save Password"].exists) {
                    decline.tap()
                }
            }
            #endif
            XCTAssertTrue(later.waitForNonExistence(timeout: 2), "Password prompt still covers the lobby")
        }
    }

    private func checkAlerts(_ enabled: Bool) {
        let toggle = app.switches["Turn notifications"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        let expected = NSPredicate(format: "value == %@", enabled ? "1" : "0")
        let state = XCTNSPredicateExpectation(predicate: expected, object: toggle)
        XCTAssertEqual(XCTWaiter.wait(for: [state], timeout: 8), .completed)
    }

    private func invite(_ title: String = "First landing", alerts: Bool = false) {
        capture("Lobby before settings")
        tap("Settings")
        capture("After tapping settings")
        XCTAssertEqual(find("settings.heading").label, "Settings")
        find("reminder.12")
        tap("reminder.12")
        if alerts {
            checkAlerts(false)
            app.switches["Quiet hours"].tap()
            app.switches["Turn notifications"].tap()
            checkAlerts(true)
        }
        capture("Reminder settings")
        tap("Back to games")

        tap("lobby.create")
        tap("field.Game name")
        enter(title + "\n", into: control("field.Game name"))
        tap("table.friend")
        tap("field.Friend 1")
        enter("luna\n", into: control("field.Friend 1"))
        tap("table.invite")
        let lost = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@", "Could not confirm the change")).firstMatch
        XCTAssertTrue(lost.waitForExistence(timeout: 10), "Expected an interrupted creation reply")
        tap("table.invite")
        find("lobby.open")
        find("Waiting for @luna to accept.")
        capture("Invitation sent")
    }

    private func lobby(_ seat: Int, title: String = "First landing", alerts: Bool = false) throws {
        app.launch()
        let state = try progress()
        if !control("lobby.create").waitForExistence(timeout: 2) {
            if control("Create a new account").exists { tap("Create a new account") }
            authenticate(seat == 0 ? "sol" : "luna", betaSignup: alerts)
        }
        if state.status == "register" && seat == 0 {
            _ = try until("second account", seconds: 110) { $0.users == 2 }
            invite(title, alerts: alerts)
        }
        if seat == 1 {
            let now = try until("invitation", seconds: 140) { $0.status != "register" }
            tap("Refresh")
            if now.status == "invite" {
                tap("lobby.join")
            } else {
                tap("lobby.open")
            }
        } else {
            tap("lobby.open")
        }
        find("game.phase")
    }

    private func play(_ seat: Int) throws {
        continueAfterFailure = false
        try lobby(seat)
        var previous = -1
        var checkedMap = false
        for _ in 0..<220 {
            let state = try until("turn or scoring", seconds: 180) {
                $0.status == "end" || ($0.seat == seat && ($0.revision ?? -1) > previous)
            }
            if state.status == "end" {
                refreshGame()
                find("scores.final")
                let scores = try XCTUnwrap(state.scores)
                XCTAssertEqual(scores.count, 2)
                for points in scores {
                    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "\(points) VP")).count > 0 ||
                        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "\(points) VP")).count > 0)
                }
                capture("Final scores")
                return
            }

            let revision = try XCTUnwrap(state.revision)
            let taps = try XCTUnwrap(state.taps)
            print("Seat \(seat), decision \(revision), generation \(state.generation ?? 0), \(state.type ?? "")")
            if !control("turn.submit").exists { refreshGame() }
            find("turn.submit")
            if state.type == "initialCards" {
                XCTAssertFalse(control("turn.submit").isEnabled)
                tap("details." + (seat == 0 ? "CrediCor" : "Helion"))
                capture("Corporation details")
                tap("Close details")
            }
            if state.type == "space" && !checkedMap {
                tap("tab.1")
                capture("Board")
                tap("tab.0")
                let cell = try XCTUnwrap(taps.first { $0.hasPrefix("map.") })
                let row = "list." + cell.dropFirst(4)
                tap(cell)
                XCTAssertTrue(find("turn.submit").isEnabled)
                tap("map.list")
                find(row)
                if cell == "map.04" {
                    XCTAssertEqual(find("turn.submit").label, "Place ocean")
                    tap("list.06")
                    find("A4 · Ocean reserve · Draw 1 card")
                    tap("map.show")
                    XCTAssertTrue(find("map.06").isSelected)
                    tap("map.list")
                    tap(row)
                    find("A2 · Ocean reserve · 2 steel")
                }
                XCTAssertTrue(find("turn.submit").isEnabled)
                capture("Legal spaces")
                tap(row)
                tap("map.show")
                XCTAssertTrue(find(cell).isSelected)
                capture("Selected space")
                checkedMap = true
            }
            for id in taps { tap(id) }
            if state.type == "initialCards" { capture("Opening review") }
            tap("turn.submit")
            _ = try until("accepted move \(revision)", seconds: 12) { ($0.revision ?? -1) > revision }
            previous = revision
            if revision == 0 {
                app.terminate()
                app.launch()
                tap("lobby.open")
                find("game.phase")
            }
        }
        XCTFail("Move bound reached without scoring")
    }

    private func counter(_ label: String) {
        let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", label + " ·")).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 4) && button.isEnabled, "Unavailable counter " + label)
        button.tap()
    }

    private func checkPayment(_ label: String, remaining: String) {
        let cash = find(label)
        let submit = find("turn.submit")
        XCTAssertEqual(cash.value as? String, remaining)
        XCTAssertTrue(app.frame.contains(cash.frame), "Cash total is off screen")
        XCTAssertLessThanOrEqual(cash.frame.maxY, submit.frame.minY)
        XCTAssertTrue(app.frame.contains(submit.frame) && submit.isHittable)
    }

    private func reviewTarget() {
        find("Asteroid")
        find("Remove 2 plants from luna")
        capture("Asteroid target after relaunch")
        tap("Skip removal")
        XCTAssertEqual(find("turn.submit").label, "Skip removal")
        tap("choice.change")
        tap("Remove 3 plants from sol (you)")
        find("You will lose your own plants.")
        XCTAssertEqual(find("turn.submit").label, "Remove 3 plants from sol (you)")
        tap("choice.change")
    }

    private func reviewRecap() {
        find("recap.toggle")
        capture("Returning turn")
        tap("recap.all")
        tap("Close activity")
        tap("recap.toggle")
        XCTAssertFalse(control("recap.all").exists)
    }

    private func asteroidPayment() {
        counter("Increase Titanium")
        counter("Increase Heat")
        counter("Increase Heat")
        find("From your balance · 9 of 33 M€")
        // A temporary visit to the lobby should retain the exact draft.
        tap("Back to games")
        tap("lobby.open")
        find("From your balance · 9 of 33 M€")
        checkPayment("From your balance · 9 of 33 M€", remaining: "24 M€ left")
        capture("Restored Asteroid payment")
    }

    private func elevatorPayment() {
        find("Add 3 M€ to pay.")
        XCTAssertFalse(find("turn.submit").isEnabled)
        counter("Increase Steel")
        find("Add 1 M€ to pay.")
        XCTAssertFalse(find("turn.submit").isEnabled)
        counter("Increase Titanium")
        XCTAssertTrue(find("turn.submit").isEnabled)
        counter("Decrease Titanium")
        XCTAssertFalse(find("turn.submit").isEnabled)
        counter("Increase Titanium")
        counter("Increase Heat")
        tap("tab.2")
        tap("tab.0")
        find("From your balance · 21 of 24 M€")
        checkPayment("From your balance · 21 of 24 M€", remaining: "3 M€ left")
        capture("Space Elevator payment")
    }

    private func coldReopen(openTable: Bool = true) {
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 8))
        // The Mac launches the installed QA bundle outside XCTest. On a
        // paired device XCTest can lose the process during a cold launch.
        XCTContext.runActivity(named: "Mars QA ready for direct reopen") { _ in
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        }
        if openTable { tap("lobby.open") }
    }

    #if targetEnvironment(simulator)
    private func signBackIn(_ seat: Int, revision: Int, alerts: Bool) throws {
        let message = seat == 0 ? "Your session expired. Sign in again to continue." : "Sign in again to continue."
        let alert = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", message))
        XCTAssertTrue(alert.firstMatch.waitForExistence(timeout: 10), "Missing session expiration notice")
        XCTAssertEqual(find("auth.submit").label, "Sign in")
        XCTAssertFalse(control("turn.submit").exists)
        capture("Expired session")
        let name = seat == 0 ? "sol" : "luna"
        authenticate(name)
        tap("Settings")
        find("@" + name)
        if alerts {
            checkAlerts(seat == 0)
            let state = try progress()
            XCTAssertEqual(state.hostAlerts, true)
            XCTAssertEqual(state.guestAlerts, false)
            // Require a fresh server read for this account, so an optimistic
            // switch value alone cannot pass the registration check.
            let before = try XCTUnwrap(state.homeReads?[name])
            tap("Refresh")
            _ = try until("settings refresh for " + name, seconds: 10) { ($0.homeReads?[name] ?? 0) > before }
            checkAlerts(seat == 0)
        }
        capture("Restored preferences")
        tap("Back to games")
        if alerts {
            XCTAssertTrue(control("settings.heading").waitForNonExistence(timeout: 5), "Still in Settings after Back")
            find("lobby.create")
        }
        tap("lobby.open")
        find("game.phase")
        find("turn.submit")
        let resumed = try progress()
        XCTAssertEqual(resumed.revision, revision)
        XCTAssertEqual(resumed.seat, seat)
    }

    private func projects(_ seat: Int, returning: Bool = false, alerts: Bool = false) throws {
        continueAfterFailure = false
        try lobby(seat, title: "Orbital exchange", alerts: alerts)
        if seat == 0 && !returning {
            find("game.tr")
            find("game.vp")
            find("game.stock")
            tap("tab.1")
            let before = try progress().viewReads?["sol"] ?? 0
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.38))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85))
            start.press(forDuration: 0.1, thenDragTo: end)
            _ = try until("pull to refresh Mars", seconds: 10) { ($0.viewReads?["sol"] ?? 0) > before }
            tap("Game menu")
            XCTAssertEqual(find("game.menu.title").label, "Orbital exchange")
            tap("game.activity")
            find("Close activity")
            tap("Close activity")
            tap("tab.0")
        }
        var previous = -1
        for _ in 0..<14 {
            let state = try until("project action or final resource checks", seconds: 100) {
                $0.status == "projectsComplete" || ($0.seat == seat && ($0.revision ?? -1) > previous)
            }
            if state.status == "projectsComplete" {
                refreshGame()
                tap("tab.3")
                find("players.order")
                capture("After exchange")
                // Large text on a small phone makes the board long enough to scroll.
                if seat == 0 && app.frame.height < 700 { try testCardsKeepPositionAndFilters() }
                return
            }
            let revision = try XCTUnwrap(state.revision)
            print("Seat \(seat), decision \(revision), project scenario")
            if alerts && revision == 12 {
                // Reopen with a simulated tap. No lobby selection or refresh.
                app.terminate()
                app.launch()
                find("game.phase")
                tap("Game menu")
                XCTAssertEqual(find("game.menu.title").label, "Orbital exchange")
                tap("game.menu.close")
                capture("Turn from alert")
            } else if returning && revision == 9 {
                refreshGame()
                try signBackIn(seat, revision: revision, alerts: alerts)
            } else if !control("turn.submit").exists {
                refreshGame()
            }
            find("turn.submit")
            // A cold launch during Asteroid must return to the target choice.
            if revision == 7 {
                app.terminate()
                app.launch()
                if returning {
                    try signBackIn(seat, revision: revision, alerts: alerts)
                } else {
                    tap("lobby.open")
                }
                reviewTarget()
            }
            if revision == 12 {
                reviewRecap()
            }
            for id in try XCTUnwrap(state.taps) {
                if revision < 2 && id == "turn.submit" && find(id).label == "Review opening" {
                    readStandardProjects()
                    // The second tap must not send the opening. The other seat makes two quick taps that must both count.
                    if seat == 0 {
                        find(id).doubleTap()
                        XCTAssertEqual(find(id).label, "Confirm opening")
                        XCTAssertEqual(try progress().revision, revision)
                        continue
                    }
                }
                tap(id)
            }
            switch revision {
            case 6:
                asteroidPayment()
            case 7:
                XCTAssertEqual(find("turn.submit").label, "Remove 2 plants from luna")
                capture("Confirm removal")
            case 8:
                elevatorPayment()
            case 10:
                find("Hired Raiders")
                XCTAssertEqual(find("turn.submit").label, "Steal 2 steel from sol")
                capture("Hired Raiders target")
            default:
                break
            }
            tap("turn.submit")
            _ = try until("accepted project action \(revision)", seconds: 12) { ($0.revision ?? -1) > revision }
            previous = revision
        }
        XCTFail("Project sequence did not finish")
    }

    private func directors(_ seat: Int) throws {
        continueAfterFailure = false
        try lobby(seat, title: "Directors")
        var previous = -1
        for _ in 0..<19 {
            let state = try until("Director action or resource checks", seconds: 100) {
                $0.status == "directorsComplete" || ($0.seat == seat && ($0.revision ?? -1) > previous)
            }
            if state.status == "directorsComplete" {
                XCTAssertEqual(state.revision, 18)
                refreshGame()
                tap("tab.3")
                find("players.order")
                capture("After Directors")
                return
            }
            let revision = try XCTUnwrap(state.revision)
            print("Seat \(seat), decision \(revision), Directors scenario")
            if !control("turn.submit").exists { refreshGame() }
            find("turn.submit")
            if revision == 11 {
                XCTAssertFalse(find("turn.submit").isEnabled)
                XCTAssertEqual(find("turn.submit").label, "Choose an outcome")
                tap("director.discard")
                XCTAssertTrue(find("turn.submit").isEnabled)
                XCTAssertEqual(find("turn.submit").label, "Discard Prelude")
                capture("Optional Prelude")
            }
            if revision == 14 {
                app.terminate()
                app.launch()
                tap("lobby.open")
                find("map.06")
                capture("Second ocean after relaunch")
            }
            if revision == 16 { XCTAssertFalse(find("turn.submit").isEnabled) }
            for (index, id) in try XCTUnwrap(state.taps).enumerated() {
                tap(id)
                if revision == 16 && index == 0 { XCTAssertFalse(find("turn.submit").isEnabled) }
            }
            switch revision {
            case 11:
                XCTAssertEqual(find("turn.submit").label, "Play for 12 M€ + 1 Director")
                capture("Buy Prelude")
            case 12:
                for _ in 0..<3 { counter("Increase Heat") }
                checkPayment("From your balance · 9 of 20 M€", remaining: "11 M€ left")
                capture("Director payment")
            case 13, 14:
                XCTAssertEqual(find("turn.submit").label, "Place ocean")
            case 16:
                XCTAssertTrue(find("turn.submit").isEnabled)
                capture("Exchange card and resource")
            default:
                break
            }
            tap("turn.submit")
            _ = try until("accepted Director action \(revision)", seconds: 12) { ($0.revision ?? -1) > revision }
            previous = revision
        }
        XCTFail("Director sequence did not finish")
    }

    // Use a saved game with a scrollable board and tagged projects in hand.
    func testCardsKeepPositionAndFilters() throws {
        continueAfterFailure = false
        app.activate()
        if !control("tab.2").exists { tap("lobby.open") }
        tap("tab.2")
        tap("cards.side.board")
        let cards = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'details.'"))
        let first = find("cards.played")
        let initial = first.frame.minY
        app.scrollViews.firstMatch.swipeUp()
        XCTAssertLessThan(first.frame.minY, initial)
        let visible = try XCTUnwrap(cards.allElementsBoundByIndex.first { $0.isHittable && app.frame.contains($0.frame) })
        let id = visible.identifier
        let frame = visible.frame

        tap("cards.side.hand")
        tap("Tags")
        let tags = ["Plant", "Building", "Space", "Animal", "Science", "Microbe", "Jovian", "Earth", "City", "Power", "Wild"]
        let tag = try XCTUnwrap(tags.first { control($0).exists })
        tap(tag)
        tap("Search Hand")
        let field = find("Search Hand by name")
        field.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        field.typeText("a")
        tap("cards.side.board")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        XCTAssertEqual(find(id).frame, frame)
        tap("tab.1")
        tap("tab.2")
        XCTAssertEqual(find(id).frame, frame)
        tap("cards.side.hand")
        XCTAssertTrue(find(tag).isSelected)
        XCTAssertEqual(find("Search Hand by name").value as? String, "a")
    }

    #if targetEnvironment(simulator)
    // Run on a fresh simulator against the isolated local pilot.
    func testComputers() {
        app.launch()
        if !control("lobby.create").waitForExistence(timeout: 2) {
            if control("Create a new account").exists { tap("Create a new account") }
            authenticate("qa" + UUID().uuidString.prefix(8).lowercased())
        }
        tap("lobby.create")
        tap("field.Game name")
        enter("Sunday crew\n", into: control("field.Game name"))
        tap("table.computer")
        tap("Atlas · Hard")
        tap("table.computer")
        tap("Vega · Easy")
        capture("Computer difficulty")
        app.swipeUp()
        tap("table.invite")
        let game = find("lobby.open")
        XCTAssertTrue(game.label.contains("Atlas · Hard CPU"))
        XCTAssertTrue(game.label.contains("Vega · Easy CPU"))
        game.tap()
        find("Choose a corporation")
        capture("Computer game opening")
    }
    #endif

    func testDirectorsHost() throws { try directors(0) }
    func testDirectorsGuest() throws { try directors(1) }

    func testAlertsHost() throws { try projects(0, returning: true, alerts: true) }
    func testAlertsGuest() throws { try projects(1, returning: true, alerts: true) }

    func testReturningHost() throws { try projects(0, returning: true) }
    func testReturningGuest() throws { try projects(1, returning: true) }

    func testProjectsHost() throws { try projects(0) }
    func testProjectsGuest() throws { try projects(1) }
    #endif

    // One controlled device run. The Mac supplies a disposable guest and
    // checks the committed game state independently after each native move.
    private func startWiFi(_ title: String) {
        continueAfterFailure = false
        app.activate()
        // Attaching to a running app can preserve a partially filled signup.
        // Switching modes clears the password. authenticate replaces the username.
        #if targetEnvironment(simulator)
        if control("Create a new account").waitForExistence(timeout: 2) { tap("Create a new account") }
        tap("field.Username")
        control("field.Username").typeText("sol")
        XCTAssertEqual(control("field.Username").value as? String, "sol")
        #endif
        if control("Sign in instead").waitForExistence(timeout: 3) { tap("Sign in instead") }
        tap("Create a new account")
        XCTAssertFalse(find("auth.submit").isEnabled)
        authenticate("sol")
        invite(title)
        tap("lobby.open")
        find("game.phase")
    }

    func testWiFiOpening() {
        startWiFi("First landing")
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("details.CrediCor")
        find("Select card")
        capture("Device corporation details")
        tap("Close details")
        tap("select.CrediCor")
        tap("turn.submit")
        tap("select.Great Aquifer")
        tap("select.Donation")
        tap("turn.submit")
        tap("turn.submit")
        capture("Device opening")
        tap("turn.submit")
        refreshGame()
        find("select.Great Aquifer")
        tap("select.Great Aquifer")
        tap("turn.submit")
        XCTAssertFalse(find("map.03").isEnabled)
        tap("map.04")
        find("A2 · Ocean reserve · 2 steel")
        tap("map.list")
        tap("list.06")
        find("A4 · Ocean reserve · Draw 1 card")
        tap("map.show")
        XCTAssertTrue(find("map.06").isSelected)
        tap("map.07")
        find("A5 · Ocean reserve")
        XCTAssertTrue(find("map.07").isSelected)
        XCTAssertFalse(find("map.06").isSelected)
        tap("map.04")
        XCTAssertFalse(find("map.07").isSelected)
        XCTAssertTrue(find("map.04").isSelected)
        XCTAssertEqual(find("turn.submit").label, "Place ocean")
        capture("Device ocean selection")
        tap("turn.submit")
        XCTAssertTrue(find("map.04").wait(for: \.isEnabled, toEqual: false, timeout: 8))
        find("map.06")
        coldReopen()
        tap("tab.1")
        capture("Device board")
        tap("tab.2")
        tap("tab.3")
        find("players.order")
        tap("tab.0")
        XCTAssertFalse(find("map.04").isEnabled)
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("map.06")
        tap("turn.submit")
        find("select.Donation")
        tap("select.Donation")
        tap("turn.submit")
        tap("Game menu")
        find("game.refresh")
        tap("game.activity")
        find("Close activity")
        capture("Device activity")
        tap("Close activity")
    }

    private func chooseOpening(_ corporation: String, _ first: String, _ second: String) {
        tap("select." + corporation)
        tap("turn.submit")
        tap("select." + first)
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("select." + second)
        tap("turn.submit")
        find("Buy project cards")
    }

    // The project list must come back where it was, on a real refresh control.
    private func readStandardProjects() {
        let list = app.scrollViews.containing(NSPredicate(format: "identifier BEGINSWITH 'details.'")).firstMatch
        let toggle = find("standard.toggle")
        XCTAssertGreaterThan(list.frame.height, 100)
        let card = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'details.'")).element(boundBy: 9)
        let start = card.frame.minY
        list.swipeUp()
        XCTAssertLessThan(card.frame.minY, start, "The cards did not scroll")
        // The header scrolls with the cards only on a short screen or with very large text.
        if app.frame.height >= 844 { XCTAssertTrue(toggle.isHittable, "Standard projects scrolled away") }
        for _ in 0..<12 where !toggle.isHittable { list.swipeDown() }
        Thread.sleep(forTimeInterval: 1)
        // Swiping back can start a refresh, which also disables the button.
        let submit = find("turn.submit")
        XCTAssertTrue(submit.isEnabled || submit.wait(for: \.isEnabled, toEqual: true, timeout: 6))
        let cardFrame = card.frame
        let toggleFrame = toggle.frame
        toggle.tap()
        find("details.Asteroid:SP")
        XCTAssertFalse(submit.isEnabled)
        XCTAssertEqual(toggle.frame, toggleFrame)
        capture("Standard projects")
        toggle.tap()
        XCTAssertEqual(card.frame, cardFrame)
        list.swipeUp()
        Thread.sleep(forTimeInterval: 1)
        let scrolledFrame = card.frame
        tap("tab.1")
        tap("tab.0")
        XCTAssertEqual(card.frame, scrolledFrame)
    }

    private func reviewOpening(_ projects: [String]) {
        for card in projects { tap("select." + card) }
        tap("turn.submit")
        find("Review your opening")
        find("\(projects.count) × 3 M€ = \(projects.count * 3) M€ for projects")
        capture("Device opening review")
        tap("turn.submit")
        refreshGame()
    }

    private func submitCard(_ name: String) {
        tap("select." + name)
        tap("turn.submit")
    }

    private func inspectLongList() {
        let details = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'details.'"))
        XCTAssertEqual(details.count, 10)
        let last = details.element(boundBy: 9)
        let first = details.element(boundBy: 0)
        let lastID = last.identifier
        XCTAssertTrue(lastID.hasPrefix("details."))
        let list = app.scrollViews.firstMatch
        XCTAssertTrue(list.exists)
        for _ in 0..<6 {
            if last.isHittable && app.frame.contains(last.frame) { break }
            list.swipeUp()
        }
        XCTAssertTrue(last.isHittable && app.frame.contains(last.frame))
        capture("End of project list")
        last.tap()
        tap("Select card")
        find("39 M€ after purchases  ·  1 project")
        tap("select." + lastID.dropFirst("details.".count))
        find("42 M€ after purchases  ·  0 projects")
        for _ in 0..<6 {
            if first.isHittable { break }
            list.swipeDown()
        }
        XCTAssertTrue(first.isHittable)
    }

    private func prepareAsteroid(inspectCards: Bool) {
        startWiFi("Orbital exchange")
        chooseOpening("Helion", "Supply Drop", "Mohole")
        if inspectCards { inspectLongList() }
        reviewOpening(["Asteroid", "Space Elevator", "Mine"])
        submitCard("Supply Drop")
        submitCard("Mohole")
        refreshGame()
        tap("Play project card")
        tap("select.Asteroid")
        asteroidPayment()
    }

    func testWiFiRecovery() {
        prepareAsteroid(inspectCards: false)
        tap("turn.submit")
        find("turn.refresh")
        XCTAssertFalse(control("turn.submit").exists)
        tap("turn.refresh")
        find("The table is still offline.")
        XCTAssertFalse(control("turn.submit").exists)
        tap("tab.2")
        tap("tab.0")
        XCTAssertFalse(control("turn.submit").exists)
        tap("turn.refresh")
        checkPayment("From your balance · 9 of 33 M€", remaining: "24 M€ left")
        tap("turn.submit")
        let notice = app.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", "Your move may have gone through. Tap Refresh game to check.")).firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 12))
        XCTAssertTrue(find("turn.refresh").isHittable)
        XCTAssertFalse(control("turn.submit").exists)
        capture("Lost payment reply")
        coldReopen(openTable: false)
        find("Couldn’t load your games")
        find("Check your connection and try again.")
        XCTAssertFalse(control("auth.submit").exists)
        capture("Offline on return")
        // A five-second service outage can span multiple foreground reads.
        // Keep the saved session until an explicit retry reaches the Worker.
        XCTAssertFalse(control("auth.submit").waitForExistence(timeout: 6))
        find("Couldn’t load your games")
        tap("Try again")
        let expired = app.descendants(matching: .any).matching(
            NSPredicate(format: "label BEGINSWITH %@", "Your session expired. Sign in again")).firstMatch
        XCTAssertTrue(expired.waitForExistence(timeout: 10))
        XCTAssertEqual(find("auth.submit").label, "Sign in")
        capture("Expired session")
        authenticate("sol")
        tap("Settings")
        find("@sol")
        find("reminder.12")
        capture("Restored preferences")
        tap("Back to games")
        tap("lobby.open")
        find("Remove 2 plants from luna")
        capture("Recovered Asteroid target")
        tap("Remove 2 plants from luna")
        tap("turn.submit")
        find("Take your next action")
        tap("tab.2")
        find("Steel, stock 8, production +0")
        find("Titanium, stock 4, production +0")
        tap("cards.side.board")
        find("cards.played")
        find("details.Asteroid")
        capture("Resources after recovery")
        tap("tab.1")
        XCTAssertTrue(find("map.04").label.contains("2 steel"))
        capture("Map bonuses after recovery")
    }

    func testWiFiProjects() {
        prepareAsteroid(inspectCards: true)
        XCTContext.runActivity(named: "Return from background with payment draft") { _ in
            XCUIDevice.shared.press(.home)
            XCTAssertTrue(app.wait(for: .runningBackground, timeout: 8) || app.state == .runningBackgroundSuspended)
            app.activate()
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 8))
            checkPayment("From your balance · 9 of 33 M€", remaining: "24 M€ left")
        }
        tap("turn.submit")
        find("Remove 2 plants from luna")
        coldReopen()
        reviewTarget()
        tap("Remove 2 plants from luna")
        XCTAssertEqual(find("turn.submit").label, "Remove 2 plants from luna")
        tap("turn.submit")
        tap("Play project card")
        tap("select.Space Elevator")
        elevatorPayment()
        tap("turn.submit")
        refreshGame()
        reviewRecap()
        tap("Perform an action from a played card")
        submitCard("Space Elevator")
        find("Take your next action")
        tap("tab.2")
        find("Steel, stock 4, production +0")
        find("Titanium, stock 3, production +1")
        tap("cards.side.board")
        find("cards.played")
        find("details.Space Elevator")
        capture("Device inventory after exchange")
        tap("tab.3")
        find("players.order")
        capture("Device turn order after exchange")
    }

    func testWiFiDirectors() {
        startWiFi("Directors")
        chooseOpening("CrediCor", "Focused Organization", "Recession")
        reviewOpening(["Arctic Algae", "Protected Habitats"])
        submitCard("Focused Organization")
        tap("Steel")
        tap("turn.submit")
        submitCard("Recession")
        refreshGame()
        tap("Play project card")
        submitCard("Arctic Algae")
        tap("Play project card")
        submitCard("Protected Habitats")
        refreshGame()
        reviewRecap()
        tap("Perform an action from a played card")
        submitCard("Focused Organization")
        find("Select resource to discard")
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("Steel")
        XCTAssertFalse(find("turn.submit").isEnabled)
        let cards = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'select.'"))
        XCTAssertEqual(cards.count, 1)
        cards.firstMatch.tap()
        XCTAssertTrue(find("turn.submit").isEnabled)
        capture("Device combined exchange")
        tap("turn.submit")
        find("Select resource to gain")
        coldReopen()
        find("Select resource to gain")
        tap("Titanium")
        tap("turn.submit")
        find("Take your next action")
        tap("tab.2")
        find("Plants, stock 5, production +0")
        find("Titanium, stock 1, production +0")
        tap("cards.side.board")
        find("cards.played")
        find("details.Arctic Algae")
        capture("Device resources after Directors")
    }

    private func goal(_ menu: String, _ name: String, _ action: String) {
        tap(menu)
        let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + " · 8 M€. ")).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 8))
        button.tap()
        XCTAssertEqual(find("turn.submit").label, action + " " + name + " · 8 M€")
        capture("Device " + name)
        tap("turn.submit")
    }

    private func checkScoreRows() throws {
        // XCTest can return multiple static texts at the same position. Count
        // rendered rows and check every matching value against its category.
        let categories = ["Terraform rating", "Milestones", "Awards", "Greenery", "Cities", "Cards"]
        let expected = ["62 VP", "5 VP", "5 VP", "14 VP", "0 VP", "0 VP"]
        let header = find("Score breakdown").frame
        let rows = try categories.map { title in
            let labels = app.staticTexts.matching(NSPredicate(format: "label == %@", title))
            return try XCTUnwrap(labels.allElementsBoundByIndex.first { $0.frame.minY >= header.maxY }, title).frame
        }
        for (above, below) in zip(rows, rows.dropFirst()) {
            XCTAssertLessThanOrEqual(above.maxY, below.minY)
        }
        var values = [Int: CGRect]()
        var fivePointRows = Set<String>()
        let scores = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH ' VP'"))
        for value in scores.allElementsBoundByIndex {
            let frame = value.frame
            let label = value.label
            guard let row = rows.firstIndex(where: { $0.minY <= frame.midY && frame.midY <= $0.maxY }) else {
                XCTAssertNotEqual(label, "5 VP", "Unexpected five-point entry outside the breakdown")
                continue
            }
            print("Score row \(categories[row]), \(label), frame \(frame)")
            XCTAssertEqual(label, expected[row], categories[row])
            if label == "5 VP" { fivePointRows.insert(categories[row]) }
            XCTAssertGreaterThan(frame.minX, rows[row].maxX)
            XCTAssertTrue(app.frame.minX <= frame.minX && frame.maxX <= app.frame.maxX)
            if let previous = values[row] {
                XCTAssertTrue(previous.contains(CGPoint(x: frame.midX, y: frame.midY)), "Duplicate score in " + categories[row])
            }
            values[row] = frame
        }
        XCTAssertEqual(values.count, categories.count)
        XCTAssertEqual(fivePointRows, ["Milestones", "Awards"])
    }

    func testWiFiScoring() throws {
        startWiFi("Last generation")
        goal("Fund an award (8 M€)", "Landlord", "Fund")
        XCTAssertTrue(control("choice.change").waitForNonExistence(timeout: 10))
        find("Fund an award (14 M€)")
        coldReopen()
        find("Fund an award (14 M€)")
        goal("Claim a milestone", "Terraformer", "Claim")
        tap("Pass for this generation")
        XCTAssertTrue(find("turn.submit").isEnabled)
        XCTAssertEqual(find("turn.submit").label, "Pass for this generation")
        tap("turn.submit")
        if control("Don't place a greenery").waitForExistence(timeout: 6) {
            tap("Don't place a greenery")
            tap("turn.submit")
        }
        find("scores.final")
        let winner = app.buttons.matching(NSPredicate(format: "label CONTAINS 'sol (you)' AND label CONTAINS '86 VP'")).firstMatch
        let guest = app.buttons.matching(NSPredicate(format: "label CONTAINS 'luna' AND label CONTAINS '20 VP'")).firstMatch
        XCTAssertTrue(winner.exists && guest.exists)
        XCTAssertLessThan(winner.frame.minY, guest.frame.minY)
        capture("Device final standings")
        winner.tap()
        find("Score breakdown")
        find("62 VP")
        find("14 VP")
        capture("Device score breakdown")
        try checkScoreRows()
    }

    func testHost() throws { try play(0) }
    func testGuest() throws { try play(1) }
}
