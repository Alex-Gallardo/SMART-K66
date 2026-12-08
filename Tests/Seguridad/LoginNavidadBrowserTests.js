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
                return frame.every((glow, i) => Math.hypot(glow.x - first[i].x, glow.y - first[i].y) > .5) &&
                    frame.some((glow, i) => Math.abs(glow.opacity - first[i].opacity) > .025);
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
                const accent = glow.matches('.login-aurora-red, .login-aurora-gold');
                return { levels, duration, accent, repeats: iterations === Infinity };
            })`);
            for (const { levels: [dim, bright, dimAgain], duration, accent, repeats } of pulses) {
                assert.ok(repeats && duration >= 11000 && bright - dim >= .18 && dimAgain === dim);
                assert.ok(accent ? bright <= .40 : bright >= .55 && bright <= .65,
                    'El rojo y el dorado deben quedar como acentos de la aurora');
            }

            const movements = accelerate => `${glows}.map(glow => {
                const motion = glow.getAnimations().find(animation => !(animation instanceof CSSAnimation));
                if (!motion) return null;
                if (${accelerate}) motion.playbackRate = 40;
                return {
                    duration: motion.effect.getTiming().duration,
                    points: motion.effect.getKeyframes().map(frame => frame.transform)
                };
            })`;
            for (let cycle = 0; cycle < 2; cycle++) {
                const previous = await evaluate(movements(true));
                assert.ok(previous.every(leg => leg && leg.duration >= 12000 && leg.duration <= 20000));
                await until(async () => {
                    const next = await evaluate(movements(false));
                    return next.every((leg, i) => leg && leg.points[0] === previous[i].points[1] && leg.points[1] !== previous[i].points[0]);
                }, `La aurora no continuó desde su destino hacia un punto nuevo en el ciclo ${cycle + 1} a ${width}px`);
            }
        }

        async function verifyDecorations(mobile) {
            const sampleFrame = `(() => {
                const flake = document.querySelector('.login-snowfall span');
                const star = document.querySelector('.login-aurora-snow span');
                const lights = document.querySelector('.login-card-lights');
                return {
                    snowY: flake.getBoundingClientRect().top,
                    star: Number(getComputedStyle(star).opacity),
                    lights: Number(getComputedStyle(lights, '::before').opacity)
                };
            })()`;
            const first = await evaluate(sampleFrame);
            await until(async () => {
                const frame = await evaluate(sampleFrame);
                return frame.snowY - first.snowY > 1 &&
                    Math.abs(frame.star - first.star) > .03 &&
                    Math.abs(frame.lights - first.lights) > .03;
            }, 'La nieve, las estrellas y las luces deben animarse sin intervención');

            const effects = await evaluate(`(() => {
                function sample(element, name, read, phases, pseudo) {
                    const animations = element.getAnimations({ subtree: Boolean(pseudo) });
                    const animation = animations.find(item =>
                        item.animationName === name && (!pseudo || item.effect.pseudoElement === pseudo));
                    if (!animation) {
                        const found = animations.map(item => item.animationName + ':' + item.effect.pseudoElement);
                        throw new Error('Falta la animación ' + name + ' ' + (pseudo || '') + '. Encontradas: ' + found.join(', '));
                    }

                    const { delay, duration, iterations } = animation.effect.getTiming();
                    const currentTime = animation.currentTime;
                    animation.pause();
                    const values = phases.map(phase => {
                        animation.currentTime = delay + duration * phase;
                        return read(element, pseudo);
                    });
                    animation.currentTime = currentTime;
                    animation.play();
                    return { values, delay, duration, loops: iterations === Infinity };
                }

                const flakes = Array.from(document.querySelectorAll('.login-snowfall span'));
                const visibleFlakes = flakes.filter(flake => getComputedStyle(flake).display !== 'none');
                const readOpacity = (element, pseudo) => Number(getComputedStyle(element, pseudo).opacity);
                const star = document.querySelector('.login-aurora-snow span');
                const lights = document.querySelector('.login-card-lights');
                const card = document.querySelector('.box-login');
                return {
                    flakeCount: visibleFlakes.length,
                    fall: sample(visibleFlakes[0], 'login-flake-fall',
                        flake => flake.getBoundingClientRect().top, [1.1, 1.8, 2.1]),
                    twinkle: sample(star, 'login-star-twinkle', readOpacity, [1.1, 1.56, 1.9]),
                    warm: sample(lights, 'login-card-lights', readOpacity, [1, 1.5, 2], '::before'),
                    cool: sample(lights, 'login-card-lights', readOpacity, [1, 1.5, 2], '::after'),
                    edge: sample(card, 'login-card-edge', (element, pseudo) => {
                        const style = getComputedStyle(element, pseudo);
                        return { angle: parseFloat(style.getPropertyValue('--login-card-glint-angle')), opacity: Number(style.opacity) };
                    }, [1.25, 1.69, 1.85, 1.99, 2.25], '::after')
                };
            })()`);

            assert.equal(effects.flakeCount, mobile ? 12 : 24);
            const [start, end, restart] = effects.fall.values;
            assert.ok(effects.fall.loops && end - start > 300 && Math.abs(restart - start) < 1, 'La nieve debe caer y volver a empezar arriba');
            for (const effect of [effects.twinkle, effects.warm, effects.cool]) {
                const [dim, bright, dimAgain] = effect.values;
                assert.ok(effect.loops && bright - dim > .5 && dimAgain === dim, 'Las estrellas y las luces deben encenderse y atenuarse en bucle');
            }
            assert.ok(effects.twinkle.duration >= 10000);
            assert.notEqual(effects.warm.delay, effects.cool.delay);
            const [off, leading, trailing, finished, resting] = effects.edge.values;
            assert.ok(effects.edge.loops && effects.edge.duration >= 18000 &&
                off.opacity === 0 && leading.opacity === 1 && trailing.opacity === 1 &&
                trailing.angle - leading.angle > 90 && finished.opacity === 0 && resting.opacity === 0,
                'El destello debe recorrer el borde y desaparecer entre pasadas');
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

            await until(() => evaluate("!document.querySelector('.box-login').getAnimations().some(animation => animation.animationName === 'fadeInLogin')"), 'La tarjeta no terminó su transición');

            if (process.env.LOGIN_SCREENSHOTS) {
                const shot = await send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.LOGIN_SCREENSHOTS, `login-${width}.png`), Buffer.from(shot.data, 'base64'));
            }

            const layout = await evaluate(`(() => {
                const aurora = document.querySelector('.login-aurora');
                const gold = aurora.querySelector('.login-aurora-gold');
                const logo = document.querySelector('.logo-k66 img');
                const hat = document.querySelector('.logo-k66-hat');
                const card = document.querySelector('.box-login');
                const lights = card.querySelector('.login-card-lights');
                const navbar = document.querySelector('.navbar');
                const submit = card.querySelector('button[type="submit"]');
                const user = document.getElementById('Usuario');
                const field = user.getBoundingClientRect();
                return {
                    width: document.documentElement.scrollWidth,
                    cardClear: hat.getBoundingClientRect().top >= navbar.getBoundingClientRect().bottom &&
                        card.getBoundingClientRect().top > logo.getBoundingClientRect().bottom,
                    logoLoaded: logo.naturalWidth > 0,
                    goldClear: innerWidth > 767 || gold.getBoundingClientRect().top > logo.getBoundingClientRect().bottom,
                    submitVisible: submit.getBoundingClientRect().bottom <= innerHeight,
                    fieldClickable: document.elementFromPoint(field.left + field.width / 2, field.top + field.height / 2) === user,
                    decorative: aurora.getAttribute('aria-hidden') === 'true' && getComputedStyle(aurora).pointerEvents === 'none',
                    lights: lights.getAttribute('aria-hidden') === 'true' && getComputedStyle(lights).pointerEvents === 'none',
                    glint: getComputedStyle(card, '::after').backgroundImage.includes('conic-gradient') &&
                        getComputedStyle(card, '::after').maskComposite.includes('exclude')
                };
            })()`);
            assert.deepEqual(layout, {
                width, cardClear: true, logoLoaded: true, goldClear: true, submitVisible: true, fieldClickable: true,
                decorative: true, lights: true, glint: true
            });
            await verifyAurora(width);
            await verifyDecorations(mobile);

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
            await until(async () => parseFloat(await evaluate(offset)) < 0, 'Las estrellas no reaccionaron al cursor');

            await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await until(async () => await evaluate(offset) === '0px', 'El desplazamiento no se restableció');
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 100 });
            assert.ok(await evaluate(`${glows}.every(glow => glow.getAnimations().length === 0 && Number(getComputedStyle(glow).opacity) > 0)`));
            assert.ok(await evaluate(`Array.from(document.querySelectorAll('.login-aurora-snow span, .login-snowfall span, .login-card-lights, .box-login'))
                .every(element => element.getAnimations({ subtree: true }).every(animation => !(animation instanceof CSSAnimation)))`),
                'La decoración debe quedar estática con movimiento reducido');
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
