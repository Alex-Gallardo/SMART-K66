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
    assert.match(view, /Html\.BeginForm\("Login", "Seguridad", new \{ ReturnUrl = ViewBag\.ReturnUrl \}, FormMethod\.Post/);
    assert.match(view, /@Html\.AntiForgeryToken\(\)/);

    // Replace MVC helpers for the standalone browser fixture and load the actual view assets.
    return view.slice(view.indexOf('<!DOCTYPE html>'))
        .replace(/="~\/([^"]+)"/g, (_, asset) => `="${pathToFileURL(path.join(ui, asset)).href}"`)
        .replaceAll('@Url.Action("Login", "Seguridad")', '/')
        .replaceAll('@Url.Action("Pedido", "Inicio")', '/Inicio/Pedido')
        .replaceAll('@@keyframes', '@keyframes')
        .replace('@DateTime.Now.Year', String(new Date().getFullYear()))
        .replace(/@using \(Html\.BeginForm.*\r?\n\s*\{/, '<form id="formaprincipal" class="form-login" method="post">')
        .replace(/^\s*@Html\..*$/gm, '')
        .replace(/<\/fieldset>\s*\}/, '</fieldset></form>');
}

async function until(probe, message) {
    for (let attempt = 0; attempt < 100; attempt++) {
        const result = await probe();
        if (result) return result;
        await delay(50);
    }
    throw new Error(message);
}

test('Login navideño en escritorio, móvil y con movimiento reducido', { timeout: 30000 }, async () => {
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
        }, 'Chrome no inició');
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
            const result = await send('Runtime.evaluate', { expression, returnByValue: true });
            assert.ok(!result.exceptionDetails, result.result.description);
            return result.result.value;
        }

        async function press(key, code) {
            const text = key === 'Enter' ? '\r' : undefined;
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, text, unmodifiedText: text });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
        }

        const glows = "Array.from(document.querySelectorAll('.login-aurora-glow'))";

        async function verifyAurora(width) {
            const sample = `${glows}.map(glow => {
                const { x, y, width, height } = glow.getBoundingClientRect();
                const { opacity, backgroundImage } = getComputedStyle(glow);
                return { x, y, opacity: Number(opacity), round: width > 0 && Math.abs(width - height) < .1 && backgroundImage.includes('circle') };
            })`;
            const first = await evaluate(sample);
            assert.equal(first.length, 4);
            assert.ok(first.every(glow => glow.round), `Los cuatro resplandores deben ser circulares a ${width}px`);

            await until(async () => {
                const frame = await evaluate(sample);
                return frame.every((glow, i) => Math.hypot(glow.x - first[i].x, glow.y - first[i].y) > 1) &&
                    frame.some((glow, i) => Math.abs(glow.opacity - first[i].opacity) > .1);
            }, `La aurora no cambió de posición y brillo por sí sola a ${width}px`);

            const pulses = await evaluate(`${glows}.map(glow => {
                const pulse = glow.getAnimations().find(animation => animation instanceof CSSAnimation);
                const { delay, duration, iterations } = pulse.effect.getTiming();
                pulse.pause();
                const levels = [1, 1.5, 2].map(cycle => {
                    pulse.currentTime = delay + duration * cycle;
                    return Number(getComputedStyle(glow).opacity);
                });
                pulse.play();
                return { levels, repeats: iterations === Infinity };
            })`);
            for (const { levels: [dim, bright, dimAgain], repeats } of pulses) {
                assert.ok(repeats && dim < .2 && bright > .85 && dimAgain < .2, 'El resplandor debe apagarse y volver a encenderse en bucle');
            }

            const movements = accelerate => `${glows}.map(glow => {
                const motion = glow.getAnimations().find(animation => !(animation instanceof CSSAnimation));
                if (!motion) return null;
                if (${accelerate}) motion.playbackRate = 40;
                return motion.effect.getKeyframes().map(frame => frame.transform);
            })`;
            for (let cycle = 0; cycle < 2; cycle++) {
                const previous = await evaluate(movements(true));
                await until(async () => {
                    const next = await evaluate(movements(false));
                    return next.every((leg, i) => leg && leg[0] === previous[i][1] && leg[1] !== previous[i][0]);
                }, `La aurora no continuó desde su destino hacia un punto nuevo en el ciclo ${cycle + 1} a ${width}px`);
            }
        }

        await send('Page.enable');
        await send('Network.enable');
        await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.loginErrors = []; window.addEventListener('error', event => window.loginErrors.push(event.message || event.target.src), true);" });
        for (const { width, height, mobile } of [
            { width: 1440, height: 900, mobile: false },
            { width: 390, height: 844, mobile: true },
            { width: 320, height: 568, mobile: true }
        ]) {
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

            await until(() => evaluate("document.querySelector('.box-login').getAnimations().length === 0"), 'La tarjeta no terminó su transición');

            if (process.env.LOGIN_SCREENSHOTS) {
                const shot = await send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.LOGIN_SCREENSHOTS, `login-${width}.png`), Buffer.from(shot.data, 'base64'));
            }

            const layout = await evaluate(`(() => {
                const aurora = document.querySelector('.login-aurora');
                const logo = document.querySelector('.logo-k66 img');
                const hat = document.querySelector('.logo-k66-hat');
                const card = document.querySelector('.box-login');
                const navbar = document.querySelector('.navbar');
                const submit = card.querySelector('button[type="submit"]');
                const user = document.getElementById('Usuario');
                const field = user.getBoundingClientRect();
                return {
                    width: document.documentElement.scrollWidth,
                    cardClear: hat.getBoundingClientRect().top >= navbar.getBoundingClientRect().bottom &&
                        card.getBoundingClientRect().top > logo.getBoundingClientRect().bottom,
                    logoLoaded: logo.naturalWidth > 0,
                    submitVisible: submit.getBoundingClientRect().bottom <= innerHeight,
                    fieldClickable: document.elementFromPoint(field.left + field.width / 2, field.top + field.height / 2) === user,
                    decorative: aurora.getAttribute('aria-hidden') === 'true' && getComputedStyle(aurora).pointerEvents === 'none',
                    lights: getComputedStyle(card, '::before').backgroundImage.includes('radial-gradient'),
                    gradient: getComputedStyle(card, '::after').backgroundImage.includes('linear-gradient')
                };
            })()`);
            assert.deepEqual(layout, {
                width, cardClear: true, logoLoaded: true, submitVisible: true, fieldClickable: true,
                decorative: true, lights: true, gradient: true
            });
            await verifyAurora(width);

            if (mobile) continue;

            assert.equal(await evaluate('document.activeElement.id'), 'Usuario');
            await press('Tab', 9);
            assert.equal(await evaluate('document.activeElement.id'), 'Password');
            await press('Tab', 9);
            assert.equal(await evaluate('document.activeElement.type'), 'submit');
            await press('Enter', 13);
            assert.equal(await evaluate("document.querySelectorAll('.form-login .has-error').length"), 2);
            assert.equal(await evaluate("getComputedStyle(document.querySelector('#loading')).display"), 'none');

            await evaluate(`(() => {
                const form = document.getElementById('formaprincipal');
                form.Usuario.value = 'prueba';
                form.Password.value = 'prueba';
                form.submit = () => { form.dataset.submitted = 'true'; };
                form.querySelector('button').click();
            })()`);
            assert.equal(await evaluate("document.querySelector('#formaprincipal').dataset.submitted"), 'true');
            assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#loading')).display"), 'none');

            const offset = "document.querySelector('.login-aurora-snow').style.getPropertyValue('--snow-x')";
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 });
            await until(async () => parseFloat(await evaluate(offset)) < 0, 'Los copos no reaccionaron al cursor');

            await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await until(async () => await evaluate(offset) === '0px', 'El desplazamiento no se restableció');
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 100 });
            assert.ok(await evaluate(`${glows}.every(glow => glow.getAnimations().length === 0 && Number(getComputedStyle(glow).opacity) > 0)`));
            assert.equal(await evaluate("getComputedStyle(document.querySelector('.login-aurora-snow span')).animationName"), 'none');
            assert.equal(await evaluate(offset), '0px');
            await send('Emulation.setEmulatedMedia', { features: [] });
            await until(() => evaluate(`${glows}.every(glow => glow.getAnimations().length === 2)`), 'La aurora no reinició al restaurar la preferencia de movimiento');
        }
    } finally {
        socket?.close();
        chrome.kill();
        await closed;
        assert.equal(path.dirname(path.resolve(tempDir)), path.resolve(os.tmpdir()));
        fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
    }
});
