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

    /// La abre desde su ícono, como cualquier otra app, y toca el principio de la canción.
    func playInstalled() {
        if webApp.state != .notRunning { webApp.terminate() }
        XCUIDevice.shared.press(.home)
        let icon = springboard.icons["WorshipFlow"].firstMatch
        XCTAssertTrue(icon.waitForExistence(timeout: 20), "no está el ícono")
        for _ in 1...3 where !icon.isHittable { springboard.swipeLeft() }
        photo("ícono")
        icon.tap()

        app = webApp
        let entry = text("Modo pianista")
        XCTAssertTrue(entry.waitForExistence(timeout: 30), "no abrió la app instalada")
        photo("instalada")
        entry.tap()
        tap("Cargar la canción")
        tap("Empezar", within: 120)
        see("Compás 2 de 4")
        photo("instalada y tocando")
    }

    /// Un botón que queda apretado, como «Repetir», para el iPhone es un interruptor (`.switch`).
    func tap(
        _ name: String, within seconds: TimeInterval = 20,
        as kind: XCUIElement.ElementType = .button
    ) {
        let button = page.descendants(matching: kind)[name].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: seconds), "no está el botón «\(name)»")
        button.tap()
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
        see("Reinicios del motor", within: 10)
        for line in page.staticTexts.allElementsBoundByIndex { tell(line.label) }
        see("16 pistas: 12 s, 0 cortes")
        see("Reinicios del motor: 0. Pistas con error: 0")
    }

    func testPianistMode() {
        openInSafari("pianista")
        photo("antes de cargar")
        tap("Cargar la canción")
        tap("Empezar", within: 120)
        see("Compás 2 de 4")
        photo("intro")

        // El segundo toque salta en el próximo compás, sin esperar a que termine la parte.
        tap("Verso 2")
        tap("Verso 2")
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
        see("Compás 2 de 8")
        photo("coro")
        tap("Sonido")
        tap("Click a la izquierda, banda a la derecha", as: .switch)
        photo("sonido")
        tap("Cerrar")
        tap("Terminar")
        XCTAssertTrue(page.buttons["Empezar"].firstMatch.waitForExistence(timeout: 20))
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
    func testInstalled() {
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
