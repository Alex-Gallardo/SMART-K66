const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

const ui = path.resolve(__dirname, '../../DiamDev.Give.UI');
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function renderFixture() {
    const view = fs.readFileSync(path.join(ui, 'Views/Seguridad/Login.cshtml'), 'utf8');
    // El formulario y su protección no deben cambiar con el tema navideño.
    assert.match(view, /Html\.BeginForm\("Login", "Seguridad", new \{ ReturnUrl = ViewBag\.ReturnUrl \}, FormMethod\.Post/);
    assert.match(view, /@Html\.AntiForgeryToken\(\)/);
    assert.match(view, /@Html\.ValidationSummary\(true/);
    assert.match(view, /id="Usuario" name="Usuario" required/);
    assert.match(view, /id="Password" name="Password" required/);
    assert.match(view, /Main\.init\(\);\s*Login\.init\(\);/);
    // Los assets navideños deben ir versionados para que el navegador no use una copia vieja en caché.
    assert.match(view, /<link href="@navidadAsset\("~\/Content\/assets\/css\/login-navidad\.css"\)"/);
    assert.match(view, /<script src="@navidadAsset\("~\/Content\/assets\/js\/login-navidad\.js"\)"/);
    assert.doesNotMatch(view, /="~\/Content\/assets\/(css|js)\/login-navidad\./);

    // Reemplaza los helpers de MVC para el fixture independiente y carga los assets reales de la vista.
    return view.slice(view.indexOf('<!DOCTYPE html>'))
        .replace(/@navidadAsset\("~\/([^"]+)"\)/g, (_, asset) => `${pathToFileURL(path.join(ui, asset)).href}?v=prueba`)
        .replace(/="~\/([^"]+)"/g, (_, asset) => `="${pathToFileURL(path.join(ui, asset)).href}"`)
        .replaceAll('@Url.Action("Login", "Seguridad")', '/')
        .replaceAll('@Url.Action("Pedido", "Inicio")', '/Inicio/Pedido')
        .replaceAll('@@keyframes', '@keyframes')
        .replace('@DateTime.Now.Year', String(new Date().getFullYear()))
        .replace(/@using \(Html\.BeginForm.*\r?\n\s*\{/, '<form id="formaprincipal" class="form-login" method="post">')
        .replace(/^\s*@Html\..*$/gm, '')
        .replace(/<\/fieldset>\s*\}/, '</fieldset></form>');
}

async function until(probe, message, attempts = 100) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        const result = await probe();
        if (result) return result;
        await delay(50);
    }
    throw new Error(message);
}

test('Login navideño en escritorio, móvil, con pestaña oculta y con movimiento reducido', { timeout: 120000 }, async () => {
    const fixture = renderFixture();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k66-login-navidad-'));
    const file = path.join(tempDir, 'login.html');
    const profile = path.join(tempDir, 'profile');
    fs.writeFileSync(file, fixture);
    const chrome = spawn(chromePath, [
        '--headless=new', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0',
        '--user-data-dir=' + profile, 'about:blank'
    ], { windowsHide: true, stdio: 'ignore' });
    const closed = once(chrome, 'close').catch(() => {});
    let socket;
    try {
        const portFile = path.join(profile, 'DevToolsActivePort');
        const port = await until(() => {
            try {
                return fs.readFileSync(portFile, 'utf8').split('\n')[0];
            } catch (error) {
                if (!['ENOENT', 'EBUSY'].includes(error.code)) throw error;
            }
        }, 'Chrome no inició', 600);
        const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        socket = new WebSocket(tab.webSocketDebuggerUrl);
        await once(socket, 'open');
        let nextId = 0;
        const pending = new Map();
        socket.addEventListener('message', ({ data }) => {
            const { id, result, error } = JSON.parse(data);
            if (!pending.has(id)) return;
            pending.get(id)(error || result);
            pending.delete(id);
        });

        async function send(method, params = {}) {
            const id = ++nextId;
            const result = await new Promise(resolve => {
                pending.set(id, resolve);
                socket.send(JSON.stringify({ id, method, params }));
            });
            assert.ok(!result.message, result.message);
            return result;
        }

        async function evaluate(expression) {
            const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
            assert.ok(!result.exceptionDetails, result.result.description);
            return result.result.value;
        }

        async function press(key, code) {
            const text = key === 'Enter' ? '\r' : undefined;
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, text, unmodifiedText: text });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
        }

        // true si el canvas de nieve cambió entre dos muestras.
        const snowMoves = `(async () => {
            const canvas = document.getElementById('xmasSnow');
            const before = canvas.toDataURL();
            await new Promise(resolve => setTimeout(resolve, 300));
            return before !== canvas.toDataURL();
        })()`;
        const runningCssAnimations = `document.getAnimations()
            .filter(animation => animation instanceof CSSAnimation && animation.playState === 'running')
            .map(animation => animation.animationName)`;

        async function verifyLayout(width, height) {
            const layout = await evaluate(`(() => {
                const scene = document.querySelector('.xmas-scene');
                const logo = document.querySelector('.logo-k66 img');
                const hat = document.querySelector('.logo-k66-hat');
                const card = document.querySelector('.box-login');
                const navbar = document.querySelector('.navbar');
                const submit = card.querySelector('button[type="submit"]');
                const user = document.getElementById('Usuario');
                const password = document.getElementById('Password');
                const clickable = input => {
                    const box = input.getBoundingClientRect();
                    return document.elementFromPoint(box.left + box.width * .6, box.top + box.height / 2) === input;
                };
                const decorative = element => element.getAttribute('aria-hidden') === 'true' && getComputedStyle(element).pointerEvents === 'none';
                const cardBox = card.getBoundingClientRect();
                return {
                    noHorizontalScroll: document.documentElement.scrollWidth === innerWidth,
                    logoLoaded: logo.naturalWidth > 0,
                    hatBelowNavbar: hat.getBoundingClientRect().top >= navbar.getBoundingClientRect().bottom,
                    cardBelowLogo: cardBox.top > logo.getBoundingClientRect().bottom,
                    cardCentered: Math.abs((cardBox.left + cardBox.right) / 2 - innerWidth / 2) < 2,
                    cardFitsWidth: cardBox.left >= 0 && cardBox.right <= innerWidth,
                    submitVisible: submit.getBoundingClientRect().bottom <= innerHeight,
                    fieldsClickable: clickable(user) && clickable(password),
                    labels: [user.labels[0].textContent, password.labels[0].textContent],
                    sceneDecorative: decorative(scene),
                    cardDecorative: ['.xmas-snowcap', '.xmas-garland'].every(selector => decorative(card.querySelector(selector))),
                    canvasSize: (() => {
                        const canvas = document.getElementById('xmasSnow');
                        const ratio = Math.min(devicePixelRatio || 1, 2);
                        return canvas.width === Math.round(innerWidth * ratio) && canvas.height === Math.round(innerHeight * ratio);
                    })(),
                    glint: getComputedStyle(card, '::after').backgroundImage.includes('conic-gradient')
                };
            })()`);
            assert.deepEqual(layout, {
                noHorizontalScroll: true, logoLoaded: true, hatBelowNavbar: true, cardBelowLogo: true,
                cardCentered: true, cardFitsWidth: true, submitVisible: true, fieldsClickable: true,
                labels: ['Usuario', 'Contraseña'], sceneDecorative: true, cardDecorative: true,
                canvasSize: true, glint: true
            }, `Distribución incorrecta a ${width}x${height}`);
        }

        async function verifyMotion(mobile) {
            assert.equal(await evaluate("document.getElementById('xmasSnow').dataset.state"), 'running');
            const flakes = Number(await evaluate("document.getElementById('xmasSnow').dataset.flakes"));
            assert.ok(flakes >= 50 && flakes <= (mobile ? 80 : 170), `Cantidad de copos fuera de rango: ${flakes}`);
            assert.ok(await evaluate(snowMoves), 'La nieve debe caer sin intervención');

            const names = new Set(await evaluate(runningCssAnimations));
            const expected = ['xmas-aurora', 'xmas-twinkle', 'xmas-moon-glow', 'xmas-shooting-star', 'xmas-window',
                'xmas-hat', 'xmas-bulb', 'xmas-garland-sway', 'xmas-card-edge', 'xmas-shimmer', 'xmas-flake-spin'];
            if (!mobile) expected.push('xmas-swing');
            for (const name of expected) {
                assert.ok(names.has(name), `Falta la animación ${name}. Encontradas: ${[...names].join(', ')}`);
            }

            // Las luces de la guirnalda deben encenderse y atenuarse en secuencia, no todas a la vez.
            const bulbs = await evaluate(`Array.from(document.querySelectorAll('.xmas-bulb ellipse')).map(bulb => {
                const animation = bulb.getAnimations().find(item => item.animationName === 'xmas-bulb');
                const { delay, duration, iterations } = animation.effect.getTiming();
                const time = animation.currentTime;
                animation.pause();
                const levels = [0, .5].map(phase => {
                    animation.currentTime = delay + duration * (2 + phase);
                    return Number(getComputedStyle(bulb).opacity);
                });
                animation.currentTime = time;
                animation.play();
                return { delay, levels, loops: iterations === Infinity };
            })`);
            assert.equal(bulbs.length, 10);
            assert.equal(new Set(bulbs.map(bulb => bulb.delay)).size, 10, 'Cada foco debe tener su propio desfase');
            for (const { levels: [dim, bright], loops } of bulbs) {
                assert.ok(loops && bright - dim > .5, 'Los focos deben encenderse y atenuarse en bucle');
            }
        }

        await send('Page.enable');
        await send('Network.enable');
        // Sin esto la ventana headless no tiene foco y :focus no aplica.
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.loginErrors = []; window.addEventListener('error', event => window.loginErrors.push(event.message || event.target.src || event.target.href || String(event.target.outerHTML).slice(0, 160)), true);" });

        for (const { width, height, mobile } of [
            { width: 1440, height: 900, mobile: false },
            { width: 390, height: 844, mobile: true },
            { width: 320, height: 568, mobile: true }
        ]) {
            await send('Emulation.setEmulatedMedia', { features: [] });
            await send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
            await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
            const url = `${pathToFileURL(file).href}?width=${width}`;
            const navigation = await send('Page.navigate', { url });
            assert.ok(!navigation.errorText, navigation.errorText);
            try {
                await until(() => evaluate(`location.search === '?width=${width}' && !!window.jQuery?.('#formaprincipal').data('validator')`), `El formulario no se inicializó a ${width}px`);
            } catch (error) {
                const state = await evaluate('({ url: location.href, title: document.title, status: document.readyState, errors: window.loginErrors, hasJQuery: !!window.jQuery, hasForm: !!document.querySelector("#formaprincipal") })');
                throw new Error(`${error.message}. ${JSON.stringify(state)}`, { cause: error });
            }

            await until(() => evaluate(`!document.getAnimations().some(animation =>
                ['xmas-card-in', 'xmas-rise', 'xmas-drop-in'].includes(animation.animationName) &&
                animation.playState !== 'finished')`), 'La entrada escalonada no terminó');

            if (process.env.LOGIN_SCREENSHOTS) {
                const shot = await send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.LOGIN_SCREENSHOTS, `login-${width}.png`), Buffer.from(shot.data, 'base64'));
            }

            await verifyLayout(width, height);
            await verifyMotion(mobile);
            // main.css importa Google Fonts por http, que la prueba bloquea a propósito; cualquier otro error es real.
            assert.deepEqual(await evaluate("window.loginErrors.filter(error => !String(error).endsWith('/Content/assets/css/main.css'))"), [],
                `Errores en la página a ${width}px`);

            if (mobile) continue;

            // --- Teclado y etiquetas flotantes --------------------------------
            assert.equal(await evaluate('document.activeElement.id'), 'Usuario');
            const labelTransform = id => evaluate(`getComputedStyle(document.querySelector('label[for="${id}"]')).transform`);
            assert.notEqual(await labelTransform('Usuario'), 'none', 'La etiqueta del campo enfocado debe flotar');
            assert.equal(await labelTransform('Password'), 'none', 'La etiqueta de un campo vacío sin foco queda en reposo');
            await press('Tab', 9);
            assert.equal(await evaluate('document.activeElement.id'), 'Password');
            await press('Tab', 9);
            assert.equal(await evaluate("document.activeElement.className"), 'xmas-eye');
            await press('Tab', 9);
            assert.equal(await evaluate('document.activeElement.type'), 'submit');

            // --- Envío vacío: errores, sacudida y sin carga --------------------
            await press('Enter', 13);
            assert.equal(await evaluate("document.querySelectorAll('.form-login .has-error').length"), 2);
            assert.equal(await evaluate("document.querySelectorAll('.form-login .help-block:not(:empty)').length"), 2);
            assert.equal(await evaluate("getComputedStyle(document.querySelector('#loading')).display"), 'none');
            assert.ok(await evaluate("document.querySelector('.box-login').classList.contains('is-shaking')"), 'La tarjeta debe sacudirse ante errores');
            await until(() => evaluate("!document.querySelector('.box-login').classList.contains('is-shaking')"), 'La sacudida no terminó');
            assert.equal(await evaluate("getComputedStyle(document.querySelector('.box-login')).opacity"), '1',
                'La tarjeta no debe repetir su entrada después de la sacudida');
            assert.ok(!(await evaluate("document.querySelector('.xmas-submit').classList.contains('is-loading')")));

            // --- Mostrar / ocultar contraseña ---------------------------------
            const eye = "document.querySelector('.xmas-eye')";
            const eyeState = () => evaluate(`({
                type: document.getElementById('Password').type,
                pressed: ${eye}.getAttribute('aria-pressed'),
                label: ${eye}.getAttribute('aria-label'),
                icon: ${eye}.querySelector('i').className,
                focus: document.activeElement.id
            })`);
            await evaluate(`${eye}.click()`);
            assert.deepEqual(await eyeState(), { type: 'text', pressed: 'true', label: 'Ocultar contraseña', icon: 'icon-eye-close', focus: 'Password' });
            await evaluate(`${eye}.click()`);
            assert.deepEqual(await eyeState(), { type: 'password', pressed: 'false', label: 'Mostrar contraseña', icon: 'icon-eye-open', focus: 'Password' });

            // --- Aviso de Bloq Mayús -------------------------------------------
            const caps = "document.querySelector('.xmas-caps').hidden";
            assert.equal(await evaluate(caps), true);
            await evaluate("document.getElementById('Password').dispatchEvent(new KeyboardEvent('keyup', { key: 'A', modifierCapsLock: true }))");
            assert.equal(await evaluate(caps), false, 'Debe avisar que Bloq Mayús está activado');
            await evaluate("document.getElementById('Password').dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }))");
            assert.equal(await evaluate(caps), true);

            // --- Envío válido: submit real, overlay y botón cargando -------------
            await evaluate(`(() => {
                const form = document.getElementById('formaprincipal');
                form.Usuario.value = 'prueba';
                form.Password.value = 'prueba';
                ${eye}.click();
                form.submit = () => { form.dataset.submitted = 'true'; };
                form.querySelector('button[type="submit"]').click();
            })()`);
            assert.equal(await evaluate("document.querySelector('#formaprincipal').dataset.submitted"), 'true');
            assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#loading')).display"), 'none');
            assert.deepEqual(await evaluate(`(() => {
                const button = document.querySelector('.xmas-submit');
                return {
                    loading: button.classList.contains('is-loading'),
                    busy: button.getAttribute('aria-busy'),
                    text: button.querySelector('.xmas-submit-label').textContent,
                    passwordHidden: document.getElementById('Password').type === 'password',
                    spinJsHidden: Array.from(document.querySelectorAll('#loading .spinner')).every(spinner => getComputedStyle(spinner).display === 'none')
                };
            })()`), { loading: true, busy: 'true', text: 'Ingresando\u2026', passwordHidden: true, spinJsHidden: true });

            // --- Parallax con el cursor -----------------------------------------
            const offset = "document.querySelector('.xmas-scene').style.getPropertyValue('--px')";
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 });
            await until(async () => parseFloat(await evaluate(offset)) < -0.5, 'El cielo no reaccionó al cursor');

            // --- Pestaña oculta: la nieve se pausa y se reanuda ----------------
            const setHidden = hidden => evaluate(`(() => {
                Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} });
                document.dispatchEvent(new Event('visibilitychange'));
                return document.getElementById('xmasSnow').dataset.state;
            })()`);
            assert.equal(await setHidden(true), 'paused');
            assert.equal(await evaluate(snowMoves), false, 'La nieve debe detenerse con la pestaña oculta');
            assert.equal(await setHidden(false), 'running');
            assert.ok(await evaluate(snowMoves), 'La nieve debe reanudarse al volver a la pestaña');

            // --- Movimiento reducido: todo estático ------------------------------
            await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await until(async () => await evaluate("document.getElementById('xmasSnow').dataset.state") === 'static', 'La nieve no quedó estática');
            assert.equal(await evaluate(offset), '0.000');
            assert.equal(await evaluate(snowMoves), false);
            assert.deepEqual(await evaluate(runningCssAnimations), [], 'No debe quedar ninguna animación CSS con movimiento reducido');
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 100 });
            await delay(100);
            assert.equal(await evaluate(offset), '0.000', 'Sin parallax con movimiento reducido');

            await send('Emulation.setEmulatedMedia', { features: [] });
            await until(async () => await evaluate("document.getElementById('xmasSnow').dataset.state") === 'running', 'La nieve no se reanudó al restaurar el movimiento');
        }
    } finally {
        socket?.close();
        chrome.kill();
        await closed;
        assert.equal(path.dirname(path.resolve(tempDir)), path.resolve(os.tmpdir()));
        fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
    }
});
