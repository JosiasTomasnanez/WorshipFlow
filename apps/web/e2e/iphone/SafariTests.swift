import UIKit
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
        // Safari muestra consejos encima de la página cuando quiere, y el toque se lo llevan ellos.
        safari.launchArguments = ["-com.apple.TipKit.HideAllTips", "1"]
    }

    override func tearDown() {
        photo("al terminar")
        XCUIDevice.shared.orientation = .portrait
        guard let failures = testRun?.failureCount, failures > 0 else { return }
        for running in [safari, webApp, springboard] where running.state == .runningForeground {
            tell(running.debugDescription)
        }
    }

    /// Algo que tiene cada pantalla y las demás no. El inicio cambia según haya canciones cargadas o no.
    let signs = [
        "inicio": "Acerca de", "prueba": "Empezar la prueba", "pianista": "Cargar la canción",
        "cargar": "Elegir archivos", "armar/nueva": "Armar una canción",
    ]

    func openInSafari(_ screen: String, port: Int = 4173, asking: String = "") {
        let address = URL(string: "http://localhost:\(port)/\(asking)#\(screen)")!
        launchSafari()
        safari.open(address)
        // La primera vez, Safari muestra carteles encima y al cerrarlos se puede perder la página. El botón que
        // frena la carga, al lado de la dirección, también se llama «Close».
        let notice = safari.buttons.matching(
            NSPredicate(
                format: "label IN {'Continue', 'Not Now', 'Close'} AND identifier != 'StopButton'")
        ).firstMatch
        var closed = 0
        while closed < 4, notice.waitForExistence(timeout: 3) {
            dismiss(notice)
            safari.open(address)
            closed += 1
        }
        // Lo guardado lo entrega un proceso aparte, y al abrir Safari puede tocarle a la pestaña que quedó de la
        // prueba anterior. Si el iPhone justo la durmió, Safari la espera 70 segundos y recién ahí sigue.
        let start = Date()
        let something = page.descendants(matching: .any)
            .matching(NSPredicate(format: "label != ''")).firstMatch
        XCTAssertTrue(something.waitForExistence(timeout: 100), "la página quedó en blanco")
        let seconds = Int(Date().timeIntervalSince(start))
        if seconds > 15 { tell("Safari tardó \(seconds) s en mostrar la página") }
        // Si justo estaba trayendo la pestaña de la prueba anterior, el pedido se pierde y queda esa. La copia que
        // elige sola la canción no muestra lo mismo.
        guard port == 4173, let sign = signs[screen] else { return }
        // Pedirla de nuevo antes de tiempo es peor: en una Mac muy ocupada tarda, y empezaría otra vez de cero.
        for _ in 1...3 where !text(sign).waitForExistence(timeout: 40) {
            photo("Safari se quedó en otra pantalla")
            safari.open(address)
        }
    }

    /// En una Mac muy ocupada, abrir Safari puede tardar más de lo que espera el XCTest.
    private func launchSafari() {
        let patient = XCTExpectedFailure.Options()
        patient.isStrict = false
        XCTExpectFailure("Safari tardó en abrir", options: patient) { safari.launch() }
        if safari.state != .runningForeground { safari.launch() }
    }

    /// La abre desde su ícono, como cualquier otra app. Dice si apareció.
    func openInstalled(within seconds: TimeInterval = 30) -> Bool {
        if webApp.state != .notRunning { webApp.terminate() }
        XCUIDevice.shared.press(.home)
        let icon = springboard.icons["WorshipFlow"].firstMatch
        XCTAssertTrue(icon.waitForExistence(timeout: 20), "no está el ícono")
        // Puede estar en otra página del inicio. Preguntar si se puede tocar lo que no se ve, con iOS 27 es una falla.
        let shown = { () -> Bool in
            let place = icon.frame
            return !place.isEmpty
                && self.springboard.frame.contains(CGPoint(x: place.midX, y: place.midY))
        }
        for _ in 1...3 where !shown() { springboard.swipeLeft() }
        icon.tap()
        app = webApp
        let opened = text("Modo pianista").waitForExistence(timeout: seconds)
        // El logo de la entrada todavía está adelante, y se queda con los toques.
        Thread.sleep(forTimeInterval: 2)
        return opened
    }

    /// Además toca el principio de la canción.
    func playInstalled() {
        // En una Mac muy ocupada, el iPhone tardó 18 segundos solo en arrancar el proceso que muestra la página.
        let start = Date()
        XCTAssertTrue(openInstalled(within: 100), "no abrió la app instalada")
        tell("La app instalada abrió en \(Int(Date().timeIntervalSince(start))) s")
        seeEventually("Ya funciona sin internet", within: 240)
        photo("instalada")
        text("Modo pianista").tap()
        load()
        tap("Empezar", within: 120)
        seePlaying()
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
        let there = button.exists
        if !there { XCTAssertTrue(button.waitForExistence(timeout: seconds), "no está el botón «\(name)»") }
        // Si es de los que tardan, aunque ya esté puede haber aparecido recién.
        if !there || seconds > 20 { changed = Date() }
        // Uno apagado no responde: la página todavía se está fijando si se puede.
        for _ in 1...20 where !button.isEnabled { Thread.sleep(forTimeInterval: 0.5) }
        // Uno que recién cambió no responde por medio segundo: podría ser el final de un doble toque.
        Thread.sleep(forTimeInterval: max(0, 0.8 + changed.timeIntervalSinceNow))
        button.tap()
        changed = Date()
    }

    func load() { tapFirst("Cargar la canción") }

    /// El primer toque después de abrir. A veces se lo lleva un cartel de Safari que recién aparece.
    func tapFirst(_ name: String, as kind: XCUIElement.ElementType = .button) {
        tap(name, as: kind)
        // El XCTest que espera a que algo se vaya cambia de nombre entre Xcode 26 y 27.
        let start = page.descendants(matching: kind)[name].firstMatch
        for _ in 1...10 where start.exists { Thread.sleep(forTimeInterval: 0.5) }
        guard start.exists else { return }
        photo("un cartel se llevó el toque")
        // En una Mac muy ocupada, Safari a veces queda achicado a un costado, como al cambiar de app.
        app.activate()
        dismiss(app.popovers.buttons.matching(NSPredicate(format: "label == 'Close'")).firstMatch)
        tap(name, as: kind)
    }

    /// Cierra un cartel de Safari, si sigue ahí: algunos se van solos.
    func dismiss(_ notice: XCUIElement) { tapIfThere(notice) }

    /// Para lo que se puede ir solo: un `tap()` a algo que ya no está hace fallar la prueba.
    func tapIfThere(_ element: XCUIElement) {
        guard let frame = try? element.snapshot().frame else { return }
        app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: frame.midX, dy: frame.midY)).tap()
    }

    /// Uno que además dice cuánto falta o desde dónde, como «Saltar ya».
    func button(startingWith name: String) -> XCUIElement {
        page.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    func see(_ words: String, within seconds: TimeInterval = 20) {
        XCTAssertTrue(text(words).waitForExistence(timeout: seconds), "no apareció «\(words)»")
    }

    /// Para lo que se hace por atrás, con lo que le sobra al equipo. Preguntarle todo el tiempo al iPhone qué
    /// está mostrando no se lo dejaría: en una Mac muy ocupada, guardar la app llegó a tardar minutos.
    func seeEventually(_ words: String, within seconds: TimeInterval) {
        let limit = Date().addingTimeInterval(seconds)
        while !text(words).exists, Date() < limit { Thread.sleep(forTimeInterval: 5) }
        see(words, within: 1)
    }

    /// Está sonando, y avanza. No se fija en un compás puntual: dura dos segundos, y una Mac muy ocupada puede
    /// tardar más que eso en contestar qué hay en la pantalla. Por lo mismo, `part` es para las partes largas.
    func seePlaying(_ part: String? = nil, within seconds: TimeInterval = 40) {
        if let part {
            // En el mapa las partes son botones: como texto suelto está solo la que suena.
            let name = page.staticTexts[part].firstMatch
            XCTAssertTrue(name.waitForExistence(timeout: seconds), "no llegó a «\(part)»")
        }
        let bar = page.descendants(matching: .any).matching(
            NSPredicate(format: "label MATCHES %@", "Compás ([2-9]|[1-9][0-9]) de [0-9]+")
        ).firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: seconds), "la canción no avanza")
    }

    func text(_ words: String) -> XCUIElement {
        page.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    /// Son para mirarlas después. En una Mac muy ocupada, a veces el simulador no llega a sacarla.
    func photo(_ name: String) {
        let patient = XCTExpectedFailure.Options()
        patient.isStrict = false
        XCTExpectFailure("no salió la foto", options: patient) {
            let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            picture.name = name
            picture.lifetime = .keepAlways
            add(picture)
        }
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
        tapFirst("Empezar la prueba")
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
        load()
        XCTAssertTrue(page.buttons["Empezar"].firstMatch.waitForExistence(timeout: 120), "no cargó")
        // El intro dura once segundos: en una Mac muy ocupada terminaba antes de llegar a pedir el salto. El verso, el doble.
        tap("Verso 1")
        tap("Empezar desde Verso 1")
        seePlaying("Verso 1")
        photo("primer verso")

        // Un toque espera a que termine la parte. «Saltar ya» va en el próximo compás.
        tap("Verso 2")
        let jump = button(startingWith: "Saltar ya")
        XCTAssertTrue(jump.waitForExistence(timeout: 5), "no ofrece saltar ya")
        tapIfThere(jump)
        seePlaying("Verso 2")
        photo("verso")
        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 2)
        photo("acostado")
        XCUIDevice.shared.orientation = .portrait

        tap("Solo pad")
        see("Suena solo el pad")
        photo("solo pad")
        tap("Coro")
        seePlaying("Coro")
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
        load()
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
        seePlaying()
        photo("otro orden")
        // La intro va dos veces y la segunda empieza sola.
        see("vez 2 de 2")
    }

    /// Una canción propia: Safari la descomprime, la guarda, la escucha y la toca. Acá la página la elige sola.
    func testOwnSong() {
        openInSafari("cargar", port: 4174)
        playOwnSong()
        // Saltar lee otra parte de los mismos archivos. Mientras repite hay tiempo de elegirla: si no, en una
        // Mac muy ocupada llegaría sola.
        tap("Repetir", as: .switch)
        tap("Parte 3")
        let jump = button(startingWith: "Saltar ya")
        if jump.waitForExistence(timeout: 5) { tapIfThere(jump) }
        seePlaying("Parte 3")
        photo("salto en la propia")

        // En otro tono se hacen archivos nuevos, leyendo los de la grabación.
        tap("Pausa")
        // El nombre está dos veces: el título y, adentro, el botón. Si hubo cortes, ahí mismo lo dice.
        page.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Firme'"))
            .element(boundBy: 1).tap()
        tap("Cambiar el tono o el tempo")
        tap("C", as: .switch)
        photo("otro tono")
        tap("Listo")
        let start = Date()
        XCTAssertTrue(
            button(startingWith: "Empezar").waitForExistence(timeout: 90), "no preparó el otro tono")
        tell("Preparó otro tono en \(Int(Date().timeIntervalSince(start))) s")
        tap("Empezar")
        seePlaying()
        photo("tocando en otro tono")
    }

    /// Una que vino en un solo archivo. Separarla es lo que más memoria pide de toda la app, y un iPhone que se queda
    /// sin ella cierra la página.
    func testSplit() {
        openInSafari("cargar", port: 4174, asking: "?entera")
        waitUntilLoaded()
        tap("Separar los instrumentos", as: .link)
        tap("Separarla")
        let start = Date()
        photo("separando")
        // No tiene quien cante, así que quedan tres.
        seeEventually("3 pistas", within: 900)
        tell("La separó en \(Int(Date().timeIntervalSince(start))) s")
        photo("separada")
        playLoaded()
    }

    /// Para llevarla a otro equipo, el iPhone ofrece guardarla en Archivos o mandarla.
    func testCopy() {
        openInSafari("cargar", port: 4174)
        waitUntilLoaded()
        // Abre un panel, y para el iPhone eso no es un botón común.
        tap("Llevarla a otro equipo", as: .any)
        // Una vez, después de ese toque, no había ningún panel. La foto muestra qué se ve si vuelve a pasar.
        if !page.buttons["Cerrar"].firstMatch.waitForExistence(timeout: 10) {
            photo("no se abrió el panel")
            tap("Llevarla a otro equipo", as: .any)
        }
        let save = button(startingWith: "Guardar el archivo")
        XCTAssertTrue(save.waitForExistence(timeout: 90), "no preparó el archivo")
        photo("para guardar")
        tap(save.label)
        photo("a dónde va")
        choose("Save to Files")
        photo("guardar en Archivos")
        choose("Save")
        tap("Listo", within: 60)
        photo("copia guardada")
    }

    /// Sin las pistas: se pega la letra con los acordes, y la toca la banda de la app.
    func testScore() {
        let sheet = """
            Barrilete
            Tempo: 120

            Verso
            D              A
            Sube con el viento
            Bm             G
            sube sin apuro

            Coro
               G        D
            Y no se cae más
               A        D
            y no se cae más
            """
        openInSafari("armar/nueva")
        let paper = page.textViews["Letra y acordes"].firstMatch
        XCTAssertTrue(paper.waitForExistence(timeout: 20), "no está el recuadro")
        UIPasteboard.general.string = sheet
        let paste = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label == 'Paste'")).firstMatch
        // Bien arriba, que ahí no llega el teclado. Un toque pone el cursor, y al dejar el dedo sale «Paste».
        let top = paper.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15))
        top.tap()
        for _ in 1...3 where !paste.exists {
            Thread.sleep(forTimeInterval: 1.5)
            top.press(forDuration: 1.2)
            _ = paste.waitForExistence(timeout: 5)
        }
        photo("para pegar")
        tapIfThere(paste)
        // En una Mac muy ocupada tarda, y seguir antes de tiempo arma una canción vacía.
        let written = { (seconds: TimeInterval) -> Bool in
            let limit = Date(timeIntervalSinceNow: seconds)
            var there = false
            while !there, Date() < limit {
                Thread.sleep(forTimeInterval: 1)
                there = (paper.value as? String)?.contains("y no se cae más") == true
            }
            return there
        }
        if !written(15) {
            tell("No se pudo pegar la letra: se la escribe")
            top.tap()
            Thread.sleep(forTimeInterval: 1.5)
            photo("para escribir")
            paper.typeText(sheet)
            XCTAssertTrue(written(60), "no entró la letra")
        }
        // El teclado tapa lo de abajo.
        tapIfThere(safari.buttons["Done"].firstMatch)
        tap("Seguir")
        see("Agregar una parte")
        photo("para armar")
        let start = Date()
        tap("Armar la canción")
        let play = page.links["Tocar"].firstMatch
        XCTAssertTrue(play.waitForExistence(timeout: 240), "la banda no terminó de tocarla")
        tell("Armó una canción con los acordes en \(Int(Date().timeIntervalSince(start))) s")
        photo("armada")
        tap("Tocar", as: .link)
        load()
        tap("Empezar", within: 60)
        seePlaying("Verso")
        photo("tocando la armada")
    }

    /// Como la cargaría una persona, con el explorador de archivos del iPhone.
    func testChooseFile() {
        openInSafari("cargar")
        text("Elegir archivos").tap()
        photo("elegir archivos")
        let files = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH 'Choose File'")).firstMatch
        if files.waitForExistence(timeout: 5) { files.tap() }
        // La otra «Firme» es la que guarda `testCopy`.
        let song = safari.cells.matching(
            NSPredicate(format: "label BEGINSWITH 'Firme' AND NOT label CONTAINS 'WorshipFlow'")
        ).firstMatch
        let phone = safari.cells.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
        // Abre en lo último que se usó. El segundo toque a «Browse» vuelve a la lista de lugares.
        for _ in 1...4 where !song.waitForExistence(timeout: 5) {
            photo("explorador")
            let next = phone.exists ? phone : safari.buttons["Browse"].firstMatch
            if next.exists { next.tap() }
        }
        // Después del último toque, la carpeta tarda en abrirse.
        XCTAssertTrue(song.waitForExistence(timeout: 10), "la canción no está para elegir")
        song.tap()
        let open = safari.buttons["Open"].firstMatch
        if open.waitForExistence(timeout: 5) { open.tap() }
        playOwnSong()
    }

    private func playOwnSong() {
        waitUntilLoaded()
        playLoaded()
    }

    private func playLoaded() {
        tapFirst("Tocar", as: .link)
        load()
        tap("Empezar", within: 60)
        seePlaying()
        photo("tocando la propia")
    }

    private func waitUntilLoaded() {
        let start = Date()
        // Como el renglón crece con el nombre, para el iPhone no es un `textField`.
        let title = page.descendants(matching: .any)
            .matching(NSPredicate(format: "placeholderValue == 'Nombre de la canción'")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 180), "no terminó de cargarla")
        tell("Cargó la canción en \(Int(Date().timeIntervalSince(start))) s")
        XCTAssertEqual(title.value as? String, "Firme")
        photo("cargada")
    }

    /// La agrega a la pantalla de inicio, que es como se recomienda usarla.
    func testInstalled() {
        openInSafari("inicio")
        // En iOS 26, «Share» está adentro de los tres puntitos.
        let more = safari.buttons["MoreMenuButton"].firstMatch
        let share = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label == 'Share'")).firstMatch
        // Si la página todavía se estaba abriendo, el menú se cierra solo.
        for _ in 1...3 where !share.exists && more.waitForExistence(timeout: 5) {
            more.tap()
            _ = share.waitForExistence(timeout: 5)
        }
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
    /// Tiene que abrir siempre, no casi siempre. Lo más difícil es cerrarla y abrirla después de haber
    /// usado otra app: el iPhone ya durmió lo que había quedado atrás.
    func testInstalled() {
        // Quien de verdad corre las apps que vienen de Safari. Sigue ahí aunque se cierre la app.
        let runner = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")
        let useAnother = {
            self.safari.activate()
            Thread.sleep(forTimeInterval: 60)
        }
        let restart = {
            self.webApp.terminate()
            if runner.state != .notRunning { runner.terminate() }
        }
        let ways: [(name: String, before: () -> Void)] = [
            ("la primera", {}), ("después de usar otra app", useAnother), ("enseguida", {}),
            ("después de usar otra app", useAnother), ("de cero", restart),
            ("después de usar otra app", useAnother),
        ]
        var missed: [String] = []
        for way in ways {
            way.before()
            let start = Date()
            var result = openInstalled() ? "sí" : ""
            if result.isEmpty {
                photo("no abrió, \(way.name)")
                missed.append(way.name)
                let late = text("Modo pianista").waitForExistence(timeout: 70)
                result = late ? "recién ahora" : "no"
            }
            let seconds = Int(Date().timeIntervalSince(start))
            tell("Instalada, sin internet. ¿Abrió \(way.name)? \(result), a los \(seconds) s")
        }
        XCTAssertEqual(missed, [], "no siempre abre sin internet")
        playInstalled()
    }

    func testSafari() {
        openInSafari("pianista")
        load()
        tap("Empezar", within: 60)
        seePlaying()
        photo("sin internet")
    }
}
