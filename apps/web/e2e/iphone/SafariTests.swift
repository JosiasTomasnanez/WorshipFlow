import XCTest

/// Usa la app como una persona, en un iPhone simulado.
///
/// Es el Safari de verdad, con sus reglas sobre archivos, memoria y sonido. Lo que no imita es un
/// iPhone lento, ni una llamada, ni la pantalla bloqueada: eso se prueba en uno real.
class PhoneTest: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    /// Acá adentro corren las que se agregan a la pantalla de inicio.
    let webApp = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    /// Donde se está usando WorshipFlow.
    lazy var app = safari
    var page: XCUIElement { app.webViews.firstMatch }

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        photo("al terminar")
        XCUIDevice.shared.orientation = .portrait
        guard let failures = testRun?.failureCount, failures > 0 else { return }
        for running in [safari, webApp, springboard] where running.state == .runningForeground {
            tell(running.debugDescription)
        }
    }

    func openInSafari(_ screen: String) {
        let address = URL(string: "http://localhost:4173/#\(screen)")!
        safari.launch()
        safari.open(address)
        // La primera vez, Safari muestra carteles encima y al cerrarlos se puede perder la página.
        let notice = safari.buttons.matching(
            NSPredicate(format: "label == 'Continue' OR label == 'Not Now' OR label == 'Close'")
        ).firstMatch
        var closed = 0
        while closed < 4, notice.waitForExistence(timeout: 3) {
            notice.tap()
            safari.open(address)
            closed += 1
        }
    }

    /// La abre desde su ícono, como cualquier otra app. Dice si apareció.
    func openInstalled() -> Bool {
        if webApp.state != .notRunning { webApp.terminate() }
        XCUIDevice.shared.press(.home)
        let icon = springboard.icons["WorshipFlow"].firstMatch
        XCTAssertTrue(icon.waitForExistence(timeout: 20), "no está el ícono")
        for _ in 1...3 where !icon.isHittable { springboard.swipeLeft() }
        icon.tap()
        app = webApp
        return text("Modo pianista").waitForExistence(timeout: 30)
    }

    /// Además toca el principio de la canción.
    func playInstalled() {
        XCTAssertTrue(openInstalled(), "no abrió la app instalada")
        see("Ya funciona sin internet", within: 60)
        photo("instalada")
        text("Modo pianista").tap()
        tap("Cargar la canción")
        tap("Empezar", within: 120)
        see("Compás 2 de 4")
        photo("instalada y tocando")
    }

    /// El último toque, o cuándo apareció el último botón que se estaba esperando.
    var changed = Date.distantPast

    /// Un botón que queda apretado, como «Repetir», para el iPhone es un interruptor (`.switch`).
    func tap(
        _ name: String, within seconds: TimeInterval = 20,
        as kind: XCUIElement.ElementType = .button
    ) {
        let button = page.descendants(matching: kind)[name].firstMatch
        if !button.exists {
            XCTAssertTrue(button.waitForExistence(timeout: seconds), "no está el botón «\(name)»")
            changed = Date()
        }
        // Uno que recién cambió no responde por medio segundo: podría ser el final de un doble toque.
        Thread.sleep(forTimeInterval: max(0, 0.8 + changed.timeIntervalSinceNow))
        closeTip()
        button.tap()
        changed = Date()
    }

    /// Safari muestra consejos encima de la página cuando quiere, y el toque se lo llevarían ellos.
    private func closeTip() {
        let close = app.popovers.buttons.matching(NSPredicate(format: "label == 'Close'")).firstMatch
        if close.exists { close.tap() }
    }

    /// Uno que además dice cuánto falta o desde dónde, como «Saltar ya».
    func button(startingWith name: String) -> XCUIElement {
        page.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    func see(_ words: String, within seconds: TimeInterval = 20) {
        XCTAssertTrue(text(words).waitForExistence(timeout: seconds), "no apareció «\(words)»")
    }

    func text(_ words: String) -> XCUIElement {
        page.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    func photo(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// Lo escribe en el registro. El script deja pasar los renglones que empiezan con una barra.
    func tell(_ words: String) {
        for line in words.components(separatedBy: "\n") { print("| \(line)") }
    }
}

/// Con el servidor prendido. Van primero, porque dejan guardado lo que usan las otras.
final class Online: PhoneTest {
    func testDeviceCheck() {
        openInSafari("prueba")
        tap("Empezar la prueba")
        see("Tocando 16 pistas a la vez", within: 120)
        let details = text("Ver todas las mediciones")
        XCTAssertTrue(details.waitForExistence(timeout: 120), "la prueba no llegó al resultado")
        photo("resultado")
        // Queda debajo de la barra de Safari.
        safari.swipeUp()
        details.tap()
        see("Reinicios:", within: 10)
        for line in page.staticTexts.allElementsBoundByIndex { tell(line.label) }
        see("16 pistas: 12 s, 0 cortes")
        see("Reinicios: 0. Pistas con error: 0")
    }

    func testPianistMode() {
        openInSafari("pianista")
        photo("antes de cargar")
        tap("Cargar la canción")
        tap("Empezar", within: 120)
        see("Compás 2 de 4")
        photo("intro")

        // Un toque espera a que termine la parte. «Saltar ya» va en el próximo compás.
        tap("Verso 2")
        let jump = button(startingWith: "Saltar ya")
        XCTAssertTrue(jump.waitForExistence(timeout: 5), "no ofrece saltar ya")
        jump.tap()
        see("Compás 2 de 8")
        photo("verso")
        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 2)
        photo("acostado")
        XCUIDevice.shared.orientation = .portrait

        tap("Solo pad")
        see("Suena solo el pad")
        photo("solo pad")
        tap("Coro")
        // Sin decir de cuántos: el orden que armó otra prueba queda guardado, y ahí el coro está partido.
        see("Compás 2 de")
        photo("coro")
        tap("Mezcla", as: .switch)
        tap("Click a la izquierda, banda a la derecha", as: .switch)
        photo("mezcla")
        tap("Pads", as: .switch)
        photo("pads")
        tap("Letra", as: .switch)
        tap("Terminar")
        XCTAssertTrue(button(startingWith: "Empezar").waitForExistence(timeout: 20))
    }

    /// Otro orden abre de nuevo los mismos archivos y los lee salteados.
    func testArrangement() {
        openInSafari("pianista")
        tap("Cargar la canción")
        tap("Orden", within: 120)
        tap("Una vez más")
        photo("orden")
        tap("Partes", as: .switch)
        // Al elegirla, la lista baja sola hasta sus compases.
        tap("Coro")
        tap("Compás 17")
        let cut = button(startingWith: "Cortar acá")
        XCTAssertTrue(cut.waitForExistence(timeout: 5), "no ofrece cortar")
        cut.tap()
        photo("partes")
        tap("Escuchar")
        see("Parar", within: 60)
        Thread.sleep(forTimeInterval: 1)
        tap("Parar")
        tap("Listo")
        tap("Empezar", within: 60)
        see("Compás 2 de 4")
        photo("otro orden")
        // La intro va dos veces y la segunda empieza sola.
        see("vez 2 de 2")
    }

    /// La agrega a la pantalla de inicio, que es como se recomienda usarla.
    func testInstalled() {
        openInSafari("inicio")
        safari.buttons["MoreMenuButton"].firstMatch.tap()
        photo("menú de Safari")
        choose("Share")
        photo("compartir")
        choose("Add to Home Screen")
        photo("agregar a inicio")
        choose("Add")
        playInstalled()
    }

    /// Una opción de un menú de Safari. Algunas aparecen recién al deslizar.
    private func choose(_ label: String) {
        let option = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", label)).firstMatch
        let more = safari.buttons["View More"].firstMatch
        for _ in 1...8 {
            if option.waitForExistence(timeout: 3), !option.isEnabled {
                // Mientras prepara el ícono, «Add» está pero todavía no responde.
                Thread.sleep(forTimeInterval: 1)
            } else if option.exists, option.isHittable {
                return option.tap()
            } else if more.exists, more.isHittable {
                more.tap()
            } else {
                safari.swipeUp()
            }
        }
        XCTFail("no está la opción «\(label)»")
    }
}

/// Con el servidor apagado: si algo no quedó guardado, no abre.
final class Offline: PhoneTest {
    /// Tiene que abrir siempre, no casi siempre, y no es lo mismo volver a abrirla enseguida que al rato,
    /// cuando el iPhone ya durmió lo que había quedado, o que con el iPhone recién prendido.
    func testInstalled() {
        // Quien de verdad corre las apps que vienen de Safari. Sigue ahí aunque se cierre la app.
        let runner = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")
        let ways: [(name: String, pause: TimeInterval, cold: Bool)] = [
            ("la primera", 0, false), ("enseguida", 0, false), ("al rato", 40, false),
            ("enseguida", 0, false), ("al rato", 40, false), ("de cero", 0, true),
            ("de cero", 0, true),
        ]
        var missed: [String] = []
        for way in ways {
            if way.cold {
                webApp.terminate()
                if runner.state != .notRunning { runner.terminate() }
            }
            Thread.sleep(forTimeInterval: way.pause)
            let start = Date()
            var result = openInstalled() ? "sí" : ""
            if result.isEmpty {
                photo("no abrió, \(way.name)")
                // El script busca este renglón para guardar lo que anotó el iPhone en ese momento.
                tell("No abrió: \(Int(start.timeIntervalSince1970))")
                let late = text("Modo pianista").waitForExistence(timeout: 70)
                let seconds = Int(Date().timeIntervalSince(start))
                result = late ? "recién a los \(seconds) s" : "no, ni en \(seconds) s"
                missed.append(way.name)
            }
            tell("Instalada, sin internet. ¿Abrió \(way.name)? \(result)")
        }
        XCTAssertEqual(missed, [], "no siempre abre sin internet")
        playInstalled()
    }

    func testSafari() {
        openInSafari("pianista")
        tap("Cargar la canción")
        tap("Empezar", within: 60)
        see("Compás 2 de 4")
        photo("sin internet")
    }
}
