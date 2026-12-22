import XCTest

/// Usa la app como una persona, en el Safari de un iPhone simulado.
///
/// Es el Safari de verdad, con sus reglas sobre archivos, memoria y sonido. Lo que no imita es un
/// iPhone lento, ni una llamada, ni la pantalla bloqueada: eso se prueba en uno real.
final class SafariTests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private var page: XCUIElement { safari.webViews.firstMatch }

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        photo("al terminar")
    }

    func testDeviceCheck() {
        open("prueba")
        tap("Empezar la prueba")
        see("Tocando 16 pistas a la vez", within: 120)
        let details = text("Ver todas las mediciones")
        XCTAssertTrue(details.waitForExistence(timeout: 120), "la prueba no llegó al resultado")
        photo("resultado")
        details.tap()
        see("Reinicios del motor", within: 10)
        for line in page.staticTexts.allElementsBoundByIndex { print("| \(line.label)") }
        see("16 pistas: 12 s, 0 cortes")
        see("Reinicios del motor: 0. Pistas con error: 0")
    }

    func testPianistMode() {
        open("pianista")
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

        tap("Solo pad")
        see("Suena solo el pad")
        photo("solo pad")
        tap("Coro")
        see("Compás 2 de 8")
        photo("coro")
        tap("Terminar")
        XCTAssertTrue(page.buttons["Empezar"].firstMatch.waitForExistence(timeout: 20))
    }

    /// Se corre con el servidor apagado, después de las otras.
    func testOffline() {
        open("pianista")
        tap("Cargar la canción")
        tap("Empezar", within: 60)
        see("Compás 2 de 4")
        photo("sin internet")
    }

    private func open(_ screen: String) {
        safari.launch()
        safari.open(URL(string: "http://localhost:4173/#\(screen)")!)
        // La primera vez, Safari puede mostrar una bienvenida encima.
        for name in ["Continue", "Not Now", "Close"] {
            let button = safari.buttons[name].firstMatch
            if button.waitForExistence(timeout: 1), button.isHittable { button.tap() }
        }
    }

    private func tap(_ name: String, within seconds: TimeInterval = 20) {
        let button = page.buttons[name].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: seconds), "no está el botón «\(name)»")
        button.tap()
    }

    private func see(_ words: String, within seconds: TimeInterval = 20) {
        XCTAssertTrue(text(words).waitForExistence(timeout: seconds), "no apareció «\(words)»")
    }

    private func text(_ words: String) -> XCUIElement {
        page.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    private func photo(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
}
