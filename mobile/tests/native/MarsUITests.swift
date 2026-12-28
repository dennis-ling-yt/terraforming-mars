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
        let stages: [[String]]?
        let scores: [Int]?
        let hostAlerts, guestAlerts: Bool?
        let homeReads: [String: Int]?
        let viewReads: [String: Int]?

        var decision: String {
            if let first = taps?.first, first.hasPrefix("option.") { return first }
            return "turn.submit"
        }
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
        if ["turn.submit", "stage.next", "stage.confirm", "stage.back", "stage.cancel", "Settings", "Refresh", "tab.0", "tab.1", "tab.2", "tab.3", "tab.4", "players.all", "Back to games"].contains(id) {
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
        // Refresh a known vertical scroll surface. The turn may be waiting,
        // showing a staged choice or already at the next decision.
        tap("tab.1")
        pullMars()
        if control("tab.0").exists { tap("tab.0") }
    }

    private func pullMars() {
        let map = find("mars.scroll")
        let start = map.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.17))
        let end = map.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.82))
        start.press(forDuration: 0.1, thenDragTo: end)
    }

    private func checkTable(_ name: String) {
        XCTAssertTrue(find("game.phase").label.hasPrefix(name + ", Generation "))
    }

    private func comparePlayers() {
        tap("tab.4")
        find("players.all")
        find("comparison.overview")
        find("comparison.sort.tr")
        find("comparison.resources")
        find("comparison.tags")
        let rows = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'comparison.row.'"))
        for name in ["sol", "luna"] {
            XCTAssertTrue(rows.matching(NSPredicate(format: "label CONTAINS[c] %@", name)).firstMatch.exists,
                          "Missing player in comparison: " + name)
        }
    }

    private func openHistory() {
        XCTAssertEqual(find("tab.3").label, "History")
        tap("tab.3")
        find("history.entries")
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

    private func invite(alerts: Bool = false) {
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
        tap("Add by username")
        tap("field.Username")
        enter("luna\n", into: control("field.Username"))
        tap("Add to game")
        find("Players · You, luna")
        // The arranged native deals use undrafted research packs.
        tap("No draft")
        tap("table.invite")
        find("Previous game unconfirmed")
        tap("Retry original game")
        let pending = find("lobby.open")
        XCTAssertTrue(pending.label.hasPrefix("Open Mars "), "Missing generated game name")
        find("Waiting for luna to accept.")
        capture("Invitation sent")
    }

    private func lobby(_ seat: Int, alerts: Bool = false) throws {
        app.launch()
        let state = try progress()
        if !control("lobby.create").waitForExistence(timeout: 2) {
            if control("Create a new account").exists { tap("Create a new account") }
            authenticate(seat == 0 ? "sol" : "luna", betaSignup: alerts)
        }
        if state.status == "register" && seat == 0 {
            _ = try until("second account", seconds: 110) { $0.users == 2 }
            invite(alerts: alerts)
        }
        if seat == 1 {
            let now = try until("invitation", seconds: 140) { $0.status != "register" }
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.26))
            start.press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85)))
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
            if !control(state.decision).exists { refreshGame() }
            find(state.decision)
            if state.type == "initialCards" {
                XCTAssertFalse(control("turn.submit").isEnabled)
                tap("details." + (seat == 0 ? "CrediCor" : "Helion"))
                capture("Corporation details")
                tap("Close details")
            }
            for id in taps { tap(id) }
            if state.type == "initialCards" { capture("Opening review") }
            tap("turn.submit")
            if let stages = state.stages {
                for choices in stages {
                    if !checkedMap && choices.contains(where: { $0.hasPrefix("map.") }) {
                        tap("tab.1")
                        capture("Board")
                        tap("tab.0")
                        let cell = try XCTUnwrap(choices.first { $0.hasPrefix("map.") })
                        XCTAssertFalse(control("map.list").exists)
                        XCTAssertFalse(control("map.show").exists)
                        capture("Legal spaces")
                        tap(cell)
                        XCTAssertTrue(find(cell).isSelected)
                        XCTAssertTrue(find("stage.next").isEnabled)
                        if cell == "map.04" {
                            tap("map.06")
                            checkPlacement("A4 · Ocean reserve. Now, before costs. Draw 1 card")
                            XCTAssertFalse(find(cell).isSelected)
                            XCTAssertTrue(find("map.06").isSelected)
                            tap(cell)
                            checkPlacement("A2 · Ocean reserve. Now, before costs. +2 steel")
                            XCTAssertFalse(find("map.06").isSelected)
                        }
                        XCTAssertTrue(find("stage.next").isEnabled)
                        XCTAssertTrue(find(cell).isSelected)
                        capture("Selected space")
                        checkedMap = true
                    }
                    for id in choices { tap(id) }
                    tap("stage.next")
                }
                find("stage.confirm")
                XCTAssertEqual(try progress().revision, revision)
                tap("stage.confirm")
            }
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

    private func checkPlacement(_ label: String) {
        let match = NSPredicate(format: "identifier == 'placement.result' AND label BEGINSWITH %@", label)
        let result = app.descendants(matching: .any).matching(match).firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 8), "Missing placement result " + label)
    }

    private func checkPayment(_ label: String, remaining: String, button: String = "turn.submit") {
        let cash = find(label)
        let submit = find(button)
        XCTAssertEqual(cash.value as? String, remaining)
        XCTAssertTrue(app.frame.contains(cash.frame), "Cash total is off screen")
        XCTAssertLessThanOrEqual(cash.frame.maxY, submit.frame.minY)
        XCTAssertTrue(app.frame.contains(submit.frame) && submit.isHittable)
    }

    private func checkPreview(_ card: String) {
        find(card)
        find("Preview · No move submitted")
    }

    private func reviewTarget() {
        checkPreview("Asteroid")
        find("Remove 2 plants from luna")
        capture("Asteroid target before payment")
        tap("Skip removal")
        XCTAssertTrue(find("choice.change").label.contains("Skip removal"))
        XCTAssertTrue(find("stage.next").isEnabled)
        tap("choice.change")
        tap("Remove 3 plants from sol (you)")
        find("You will lose your own plants.")
        XCTAssertTrue(find("choice.change").label.contains("Remove 3 plants from sol (you)"))
        tap("choice.change")
    }

    private func stageTarget(_ label: String) {
        tap(label)
        XCTAssertTrue(find("choice.change").label.contains(label))
        tap("stage.next")
        find("stage.confirm")
        find(label)
        capture("Confirm " + label)
    }

    private func stageAsteroid() {
        tap("turn.submit")
        reviewTarget()
        tap("stage.back")
        checkPayment("From your balance · 9 of 33 M€", remaining: "24 M€ left")
        tap("turn.submit")
        stageTarget("Remove 2 plants from luna")
    }

    private func stageExchange() {
        find("Select resource to discard")
        XCTAssertFalse(find("stage.next").isEnabled)
        tap("Steel")
        XCTAssertFalse(find("stage.next").isEnabled)
        let cards = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'select.'"))
        XCTAssertEqual(cards.count, 1)
        cards.firstMatch.tap()
        XCTAssertTrue(find("stage.next").isEnabled)
        capture("Combined exchange")
        tap("stage.next")
        XCTAssertEqual(find("stage.confirm").label, "Confirm and draw")
    }

    private func stageDirectorPurchase() {
        checkPayment("From your balance · 12 of 20 M€", remaining: "8 M€ left", button: "stage.next")
        tap("payment.custom")
        for _ in 0..<3 { counter("Increase Heat") }
        checkPayment("From your balance · 9 of 20 M€", remaining: "11 M€ left", button: "stage.next")
        capture("Director payment")
        tap("stage.next")
        tap("map.04")
        checkPlacement("A2 · Ocean reserve. Now, before costs. +2 steel")
        tap("stage.next")
        XCTAssertTrue(find("map.04").wait(for: \.isEnabled, toEqual: false, timeout: 8))
        find("map.06")
    }

    private func reviewRecap() {
        find("recap.toggle")
        capture("Returning turn")
        tap("recap.all")
        find("history.entries")
        tap("tab.0")
        tap("recap.toggle")
        XCTAssertFalse(control("recap.all").exists)
    }

    private func asteroidPayment() {
        tap("payment.split.1")
        tap("payment.custom")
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
        checkPayment("From your balance · 1 of 24 M€", remaining: "23 M€ left")
        tap("payment.custom")
        for _ in 0..<7 { counter("Decrease Steel") }
        for _ in 0..<4 { counter("Decrease Titanium") }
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
        XCTAssertFalse(control("option.0").exists)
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
        find("option.0")
        let resumed = try progress()
        XCTAssertEqual(resumed.revision, revision)
        XCTAssertEqual(resumed.seat, seat)
    }

    private func projects(_ seat: Int, returning: Bool = false, alerts: Bool = false) throws {
        continueAfterFailure = false
        try lobby(seat, alerts: alerts)
        if seat == 0 && !returning {
            let owner = find("seat.red").label
            XCTAssertTrue(owner.contains("sol (you), Seat 1") && owner.contains(" TR"))
            XCTAssertTrue(owner.contains("victory points") || control("game.ownScore").label.contains("victory points"))
            XCTAssertTrue(find("seat.green").label.contains("luna, Seat 2"))
            find("game.stock")
            checkTable("luna")
            tap("tab.1")
            let before = try progress().viewReads?["sol"] ?? 0
            pullMars()
            _ = try until("pull to refresh Mars", seconds: 10) { ($0.viewReads?["sol"] ?? 0) > before }
            openHistory()
            tap("tab.0")
        }
        var previous = -1
        for _ in 0..<14 {
            let state = try until("project action or final resource checks", seconds: 100) {
                $0.status == "projectsComplete" || ($0.seat == seat && ($0.revision ?? -1) > previous)
            }
            if state.status == "projectsComplete" {
                refreshGame()
                comparePlayers()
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
                checkTable("luna")
                capture("Turn from alert")
            } else if returning && revision == 9 {
                refreshGame()
                try signBackIn(seat, revision: revision, alerts: alerts)
            } else if revision == 8 {
                // The payment and target were committed together. Do not
                // refresh the deliberately expired session before relaunch.
                app.terminate()
                app.launch()
                if returning {
                    try signBackIn(seat, revision: revision, alerts: alerts)
                } else {
                    tap("lobby.open")
                }
                find("Take your next action")
                XCTAssertFalse(control("stage.confirm").exists)
            } else if !control(state.decision).exists {
                refreshGame()
            }
            find(state.decision)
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
            if revision == 12 { checkAction("Space Elevator") }
            switch revision {
            case 6:
                asteroidPayment()
                stageAsteroid()
                XCTAssertEqual(try progress().revision, 6)
                tap("stage.confirm")
            case 8:
                elevatorPayment()
                tap("turn.submit")
            case 9:
                tap("turn.submit")
                checkPreview("Hired Raiders")
                stageTarget("Steal 2 steel from sol")
                XCTAssertEqual(try progress().revision, 9)
                tap("stage.confirm")
            default:
                tap("turn.submit")
            }
            _ = try until("accepted project action \(revision)", seconds: 12) { ($0.revision ?? -1) > revision }
            previous = revision
        }
        XCTFail("Project sequence did not finish")
    }

    private func directors(_ seat: Int) throws {
        continueAfterFailure = false
        try lobby(seat)
        var previous = -1
        for _ in 0..<19 {
            let state = try until("Director action or resource checks", seconds: 100) {
                $0.status == "directorsComplete" || ($0.seat == seat && ($0.revision ?? -1) > previous)
            }
            if state.status == "directorsComplete" {
                XCTAssertEqual(state.revision, 18)
                refreshGame()
                comparePlayers()
                capture("After Directors")
                return
            }
            let revision = try XCTUnwrap(state.revision)
            print("Seat \(seat), decision \(revision), Directors scenario")
            if !control(state.decision).exists { refreshGame() }
            find(state.decision)
            if revision == 11 {
                XCTAssertFalse(find("turn.submit").isEnabled)
                XCTAssertEqual(find("turn.submit").label, "Choose an outcome")
                tap("director.discard")
                XCTAssertTrue(find("turn.submit").isEnabled)
                XCTAssertEqual(find("turn.submit").label, "Discard Prelude")
                capture("Optional Prelude")
            }
            for id in try XCTUnwrap(state.taps) { tap(id) }
            if revision == 10 { checkAction("Board of Directors") }
            if revision == 15 { checkAction("Focused Organization", staged: true) }
            if revision == 11 {
                XCTAssertTrue(find("select.Great Aquifer").label.contains("Play for 12 M€ + 1 Director"))
                XCTAssertEqual(find("turn.submit").label, "Continue · Great Aquifer")
                capture("Buy Prelude")
            }
            tap("turn.submit")
            switch revision {
            case 2, 4, 9:
                if revision == 2 { XCTAssertEqual(find("stage.confirm").label, "Confirm and draw") }
                tap("stage.confirm")
            case 11:
                stageDirectorPurchase()
                XCTAssertEqual(try progress().revision, 11)
                // A private preview is discarded by a cold launch. The paid
                // offer is still pending and the first ocean is still legal.
                app.terminate()
                app.launch()
                tap("lobby.open")
                submitCard("Great Aquifer")
                stageDirectorPurchase()
                capture("Second ocean after relaunch")
                tap("map.06")
                tap("stage.next")
                XCTAssertEqual(find("stage.confirm").label, "Confirm and draw")
                XCTAssertEqual(try progress().revision, 11)
                tap("stage.confirm")
            case 15:
                stageExchange()
                XCTAssertEqual(try progress().revision, 15)
                tap("stage.confirm")
            default:
                break
            }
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
        let tags = find("filters.tagRow").descendants(matching: .button).allElementsBoundByIndex
        let tag = try XCTUnwrap(tags.first { $0.isHittable }).identifier
        tap(tag)
        tap("filters.search")
        let field = find("filters.query")
        field.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        field.typeText("a")
        XCTAssertEqual(field.value as? String, "a")
        field.typeText("\n")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        find("filters.remove.query")
        tap("cards.side.board")
        XCTAssertEqual(find(id).frame, frame)
        tap("tab.1")
        tap("tab.2")
        XCTAssertEqual(find(id).frame, frame)
        tap("cards.side.hand")
        XCTAssertTrue(find(tag).isSelected)
        find("filters.remove.query")
        tap("filters.search")
        XCTAssertEqual(find("filters.query").value as? String, "a")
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
        tap("table.computer")
        tap("Atlas · Hard")
        tap("table.computer")
        tap("Vega · Easy")
        capture("Computer difficulty")
        app.swipeUp()
        tap("table.invite")
        let game = find("lobby.open")
        XCTAssertTrue(game.label.contains("Atlas"))
        XCTAssertTrue(game.label.contains("Vega"))
        XCTAssertFalse(game.label.contains("CPU"))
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
    private func startWiFi() {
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
        invite()
        tap("lobby.open")
        find("game.phase")
    }

    func testWiFiOpening() {
        startWiFi()
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("details.CrediCor")
        find("Select card")
        capture("Device corporation details")
        tap("Close details")
        chooseOpening("CrediCor", "Great Aquifer", "Donation")
        tap("turn.submit")
        capture("Device opening")
        tap("turn.submit")
        refreshGame()
        find("select.Great Aquifer")
        tap("select.Great Aquifer")
        tap("turn.submit")
        XCTAssertFalse(find("map.03").isEnabled)
        tap("map.04")
        checkPlacement("A2 · Ocean reserve. Now, before costs. +2 steel")
        XCTAssertTrue(find("map.04").isSelected)
        tap("map.06")
        checkPlacement("A4 · Ocean reserve. Now, before costs. Draw 1 card")
        XCTAssertFalse(find("map.04").isSelected)
        XCTAssertTrue(find("map.06").isSelected)
        tap("map.07")
        checkPlacement("A5 · Ocean reserve")
        XCTAssertTrue(find("map.07").isSelected)
        XCTAssertFalse(find("map.06").isSelected)
        tap("map.04")
        XCTAssertFalse(find("map.07").isSelected)
        XCTAssertTrue(find("map.04").isSelected)
        XCTAssertTrue(find("stage.next").isEnabled)
        capture("Device ocean selection")
        tap("stage.next")
        XCTAssertTrue(find("map.04").wait(for: \.isEnabled, toEqual: false, timeout: 8))
        find("map.06")
        // No tile or Prelude was committed. A cold reopen must return to
        // the initial Prelude offer and both sites must still be available.
        coldReopen()
        find("select.Great Aquifer")
        tap("tab.1")
        capture("Device board")
        tap("tab.2")
        comparePlayers()
        tap("tab.0")
        submitCard("Great Aquifer")
        XCTAssertTrue(find("map.04").isEnabled)
        XCTAssertTrue(find("map.06").isEnabled)
        XCTAssertFalse(find("stage.next").isEnabled)
        tap("map.04")
        tap("stage.next")
        XCTAssertTrue(find("map.04").wait(for: \.isEnabled, toEqual: false, timeout: 8))
        tap("map.06")
        tap("stage.next")
        XCTAssertEqual(find("stage.confirm").label, "Confirm and draw")
        tap("stage.confirm")
        find("select.Donation")
        tap("select.Donation")
        tap("turn.submit")
        openHistory()
        capture("Device activity")
        tap("tab.0")
    }

    private func chooseOpening(_ corporation: String, _ first: String, _ second: String) {
        tap("select." + corporation)
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("select." + first)
        XCTAssertFalse(find("turn.submit").isEnabled)
        tap("select." + second)
        XCTAssertTrue(find("turn.submit").isEnabled)
        find("Projects")
    }

    // The project list must come back where it was, on a real refresh control.
    private func readStandardProjects() {
        let list = find("turn.scroll")
        let book = find("opening.browse.2")
        XCTAssertGreaterThan(list.frame.height, 100)
        let card = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'details.'")).element(boundBy: 9)
        let start = card.frame.minY
        list.swipeUp()
        XCTAssertLessThan(card.frame.minY, start, "The cards did not scroll")
        XCTAssertTrue(book.isHittable, "Standard projects scrolled away")
        Thread.sleep(forTimeInterval: 1)
        let cardFrame = card.frame
        let bookFrame = book.frame
        tap("opening.browse.2")
        find("details.Asteroid:SP")
        XCTAssertFalse(control("turn.submit").isHittable)
        capture("Standard projects")
        tap("filters.close")
        XCTAssertTrue(find("turn.submit").isEnabled)
        XCTAssertEqual(book.frame, bookFrame)
        XCTAssertEqual(card.frame, cardFrame)
        tap("tab.1")
        find("map.04")
        tap("tab.0")
        XCTAssertEqual(card.frame, cardFrame)
    }

    private func reviewOpening(_ projects: [String]) {
        for card in projects { tap("select." + card) }
        tap("turn.submit")
        find("Review your opening")
        for i in 0..<3 { find("review.edit.\(i)") }
        for card in projects { find("details." + card) }
        find("\(projects.count) × 3 M€ = \(projects.count * 3) M€ for projects")
        capture("Device opening review")
        tap("turn.submit")
        refreshGame()
    }

    private func checkAction(_ name: String, staged: Bool = false) {
        XCTAssertTrue(find("select." + name).label.hasSuffix("Undo selection"))
        XCTAssertEqual(find("turn.submit").label, (staged ? "Continue · " : "Use ") + name)
        XCTAssertTrue(find("turn.submit").isEnabled)
    }

    private func submitCard(_ name: String) {
        tap("select." + name)
        tap("turn.submit")
    }

    private func inspectLongList() {
        // Two corporations, four Preludes and ten projects share one list.
        let details = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'details.'"))
        XCTAssertEqual(details.count, 16)
        let last = details.element(boundBy: 15)
        let first = details.element(boundBy: 6)
        let lastID = last.identifier
        XCTAssertTrue(lastID.hasPrefix("details."))
        let list = find("turn.scroll")
        XCTAssertTrue(list.exists)
        for _ in 0..<6 {
            if last.isHittable && app.frame.contains(last.frame) { break }
            list.swipeUp()
        }
        XCTAssertTrue(last.isHittable && app.frame.contains(last.frame))
        capture("End of project list")
        last.tap()
        tap("Select card")
        find("39 M€ left")
        find("1 of 10 · 3 M€ each")
        tap("select." + lastID.dropFirst("details.".count))
        find("42 M€ left")
        find("0 of 10 · 3 M€ each")
        // Projects now start below the corporation and Preludes. A full
        // flick can jump past the first project in either direction.
        for _ in 0..<6 {
            let frame = first.frame
            if first.isHittable && list.frame.contains(frame) { break }
            let down = frame.midY < list.frame.midY
            let start = list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: down ? 0.25 : 0.75))
            let end = list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: down ? 0.75 : 0.25))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: 300, thenHoldForDuration: 0.2)
        }
        XCTAssertTrue(first.isHittable && list.frame.contains(first.frame))
        capture("First project after inspection")
    }

    private func prepareAsteroid(inspectCards: Bool) {
        startWiFi()
        chooseOpening("Helion", "Supply Drop", "Mohole")
        if inspectCards { inspectLongList() }
        reviewOpening(["Asteroid", "Space Elevator", "Mine"])
        submitCard("Supply Drop")
        submitCard("Mohole")
        refreshGame()
        tap("Play project")
        tap("select.Asteroid")
        asteroidPayment()
    }

    func testWiFiRecovery() {
        prepareAsteroid(inspectCards: false)
        stageAsteroid()
        tap("stage.confirm")
        find("turn.refresh")
        XCTAssertFalse(control("turn.submit").exists)
        XCTAssertFalse(control("stage.confirm").exists)
        tap("turn.refresh")
        find("The table is still offline.")
        XCTAssertFalse(control("turn.submit").exists)
        XCTAssertFalse(control("stage.confirm").exists)
        tap("tab.2")
        tap("tab.0")
        XCTAssertFalse(control("turn.submit").exists)
        XCTAssertFalse(control("stage.confirm").exists)
        tap("turn.refresh")
        find("stage.confirm")
        find("Remove 2 plants from luna")
        // Verify the exact restored payment, then confirm its target again.
        tap("stage.back")
        tap("stage.back")
        checkPayment("From your balance · 9 of 33 M€", remaining: "24 M€ left")
        tap("turn.submit")
        stageTarget("Remove 2 plants from luna")
        tap("stage.confirm")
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
        find("Take your next action")
        XCTAssertFalse(control("stage.confirm").exists)
        XCTAssertFalse(control("Remove 2 plants from luna").exists)
        capture("Recovered Asteroid payment and target")
        tap("tab.2")
        find("Steel, stock 8, production +0, worth 2 megacredits each")
        find("Titanium, stock 4, production +0, worth 3 megacredits each")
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
        stageAsteroid()
        tap("stage.cancel")
        tap("Play project")
        tap("select.Asteroid")
        asteroidPayment()
        stageAsteroid()
        tap("stage.confirm")
        find("Take your next action")
        coldReopen()
        find("Take your next action")
        XCTAssertFalse(control("stage.confirm").exists)
        tap("Play project")
        tap("select.Space Elevator")
        elevatorPayment()
        tap("turn.submit")
        refreshGame()
        reviewRecap()
        tap("Use Space Elevator")
        checkAction("Space Elevator")
        tap("turn.submit")
        find("Take your next action")
        tap("tab.2")
        find("Steel, stock 4, production +0, worth 2 megacredits each")
        find("Titanium, stock 3, production +1, worth 3 megacredits each")
        tap("cards.side.board")
        find("cards.played")
        find("details.Space Elevator")
        capture("Device inventory after exchange")
        comparePlayers()
        capture("Device turn order after exchange")
    }

    func testWiFiDirectorShortfall() {
        startWiFi()
        let card = "select.Industrial Complex"
        let warning = "3 M€ short of the 30 M€ needed to play."
        let outcome = "The Prelude will be discarded. Receive 15 M€."
        find(warning)
        XCTAssertTrue(find(card).label.contains(outcome))
        XCTAssertFalse(control("If played now · 5 production types → 1").exists)
        capture("Director shortfall")
        tap("director.discard")
        XCTAssertEqual(find("turn.submit").label, "Discard Prelude")
        for attempt in 0...1 {
            submitCard("Industrial Complex")
            tap("stage.next")
            find(warning)
            find(outcome)
            XCTAssertEqual(find("stage.confirm").label, "Spend 1 Director and discard")
            if attempt == 0 {
                capture("Paid discard confirmation")
                tap("stage.cancel")
                XCTAssertTrue(find(card).label.contains("Directors · 4 → 3"))
            }
        }
        tap("stage.confirm")
        find("Take your next action")
        tap("tab.2")
        tap("cards.side.board")
        find("details.Board of Directors")
        XCTAssertFalse(control("details.Industrial Complex").exists)
        capture("After paid discard")
    }

    func testWiFiDirectors() {
        startWiFi()
        chooseOpening("CrediCor", "Focused Organization", "Recession")
        reviewOpening(["Arctic Algae", "Protected Habitats"])
        submitCard("Focused Organization")
        XCTAssertEqual(find("stage.confirm").label, "Confirm and draw")
        tap("stage.confirm")
        tap("Steel")
        tap("turn.submit")
        submitCard("Recession")
        tap("stage.confirm")
        refreshGame()
        tap("Play project")
        submitCard("Arctic Algae")
        tap("Play project")
        submitCard("Protected Habitats")
        refreshGame()
        reviewRecap()
        tap("Use Focused Organization")
        checkAction("Focused Organization", staged: true)
        tap("turn.submit")
        stageExchange()
        tap("stage.confirm")
        find("Select resource to gain")
        coldReopen()
        find("Select resource to gain")
        tap("Titanium")
        tap("turn.submit")
        find("Take your next action")
        tap("tab.2")
        find("Plants, stock 5, production +0")
        find("Titanium, stock 1, production +0, worth 3 megacredits each")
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
        let tabs = find("tab.2").frame
        let rows = try categories.map { title in
            let labels = app.staticTexts.matching(NSPredicate(format: "label == %@", title))
            // The Cards tab also matches and can precede its score
            // row in the accessibility tree. Use visual order inside the board.
            let candidates = labels.allElementsBoundByIndex.map { $0.frame }
            let match = candidates.filter { $0.minY >= header.maxY && $0.maxY < tabs.minY }
                .min { $0.minY < $1.minY }
            print("Score label \(title) candidates \(candidates)")
            return try XCTUnwrap(match, title)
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
        startWiFi()
        XCTAssertEqual(find("Fund an award").value as? String, "8 M€")
        goal("Fund an award", "Landlord", "Fund")
        XCTAssertTrue(control("choice.change").waitForNonExistence(timeout: 10))
        XCTAssertEqual(find("Fund an award").value as? String, "14 M€")
        coldReopen()
        XCTAssertEqual(find("Fund an award").value as? String, "14 M€")
        goal("Claim milestone", "Terraformer", "Claim")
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
