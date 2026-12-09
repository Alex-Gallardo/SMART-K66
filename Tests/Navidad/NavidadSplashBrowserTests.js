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
const splashFiles = ['navidad-splash-loader.js', 'navidad-splash.css', 'navidad-splash.js', 'navidad-splash-escenas.js'];

function fileUrl(asset) {
    const href = pathToFileURL(path.join(ui, asset)).href;
    return asset.endsWith('/') && !href.endsWith('/') ? href + '/' : href;
}

test('Archivos del splash navideño: layout, versión, csproj y GSAP', () => {
    const layout = fs.readFileSync(path.join(ui, 'Views/Shared/_Layout.cshtml'), 'utf8');
    const brand = layout.match(/<a class="navbar-brand app-brand"[^>]*>/);
    assert.ok(brand, 'Falta el enlace de la marca en el navbar');
    assert.doesNotMatch(brand[0], /href=/, 'El logo no debe redirigir mientras el splash esté activo');
    assert.match(layout, /<img class="app-brand-logo" src="@Url\.Content\("~\/Content\/assets\/images\/logo\.png"\)"/);
    // El cargador va versionado con la fecha de sus archivos para no servir copias viejas en caché.
    assert.match(layout, /navidad-splash-loader\.js"\)\?v=@\(navidadSplashVersion\)"/);
    assert.match(layout, /data-content="@Url\.Content\("~\/Content\/"\)" data-version="@\(navidadSplashVersion\)" defer/);
    for (const file of splashFiles) {
        assert.ok(layout.includes(`"${file}"`), `La versión del splash debe considerar ${file}`);
        assert.ok(fs.existsSync(path.join(ui, 'Content/navidad-splash', file)), `Falta ${file}`);
    }
    // El resto del layout no se toca: el loader va justo antes de la sección de scripts de cada vista.
    assert.match(layout, /navidad-splash-loader[\s\S]*?<\/script>\s*@RenderSection\("scripts", required: false\)/);

    const project = fs.readFileSync(path.join(ui, 'DiamDev.Give.UI.csproj'), 'utf8');
    for (const include of [
        ...splashFiles.map(file => 'Content\\navidad-splash\\' + file),
        'Content\\assets\\plugins\\gsap\\gsap.min.js',
        'Content\\assets\\plugins\\gsap\\MotionPathPlugin.min.js',
        'Content\\img\\logos\\LogoEscocesa.svg'
    ]) {
        assert.ok(project.includes(`<Content Include="${include}" />`), `El csproj no publica ${include}`);
        assert.ok(fs.existsSync(path.join(ui, include.split('\\').join('/'))), `No existe ${include}`);
    }
    for (const plugin of ['gsap.min.js', 'MotionPathPlugin.min.js']) {
        assert.match(fs.readFileSync(path.join(ui, 'Content/assets/plugins/gsap', plugin), 'utf8').slice(0, 80), /3\.13\.0/);
    }
});

function renderFixture() {
    const layout = fs.readFileSync(path.join(ui, 'Views/Shared/_Layout.cshtml'), 'utf8');
    const brand = layout.match(/<a class="navbar-brand app-brand">[\s\S]*?<\/a>/)[0];
    const loader = layout.match(/<script src="@Url\.Content\("~\/Content\/navidad-splash\/navidad-splash-loader\.js"\)[\s\S]*?<\/script>/)[0];
    const razor = markup => markup
        .replace(/@Url\.Content\("~\/([^"]*)"\)/g, (_, asset) => fileUrl(asset))
        .replaceAll('@(navidadSplashVersion)', 'prueba');
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Splash navideño</title>
<link rel="stylesheet" href="${fileUrl('Content/assets/plugins/bootstrap/css/bootstrap.min.css')}">
<link rel="stylesheet" href="${fileUrl('Content/ui-shell.css')}">
</head><body>
<div class="navbar navbar-inverse navbar-fixed-top app-navbar"><div class="container app-navbar-container"><div class="navbar-header">
${razor(brand)}
</div></div></div>
<main style="padding:120px 40px"><h1>Dashboard</h1><button id="previo" type="button">Acción</button></main>
${razor(loader)}
</body></html>`;
}

async function until(probe, message, attempts = 100) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        const result = await probe();
        if (result) return result;
        await delay(50);
    }
    throw new Error(message);
}

test('Splash navideño: doble clic en escritorio, cierre, repetición, móvil y movimiento reducido', { timeout: 300000 }, async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k66-splash-navidad-'));
    const file = path.join(tempDir, 'splash.html');
    const profile = path.join(tempDir, 'profile');
    fs.writeFileSync(file, renderFixture());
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
            assert.ok(!result.exceptionDetails, result.exceptionDetails && (result.result.description || result.exceptionDetails.text));
            return result.result.value;
        }

        async function mouse(x, y, clickCount) {
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
        }

        async function press(key, code) {
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
        }

        const center = selector => evaluate(`(() => {
            const box = document.querySelector('${selector}').getBoundingClientRect();
            return [box.left + box.width / 2, box.top + box.height / 2];
        })()`);

        async function clickLogo(times) {
            const [x, y] = await center('.app-brand-logo');
            for (let count = 1; count <= times; count++) {
                await mouse(x, y, count);
            }
        }

        const isOpen = "!!(window.K66NavidadSplash && K66NavidadSplash.isOpen && document.querySelector('.k66x'))";
        const isClosed = "!document.querySelector('.k66x') && !(window.K66NavidadSplash && K66NavidadSplash.isOpen)";
        const splashLoaded = "!!window.gsap || !!window.K66NavidadSplash || !!document.querySelector('script[src*=\"gsap\"], link[href*=\"navidad-splash.css\"]')";
        // Animaciones CSS en curso dentro del splash.
        const splashCssAnimations = `document.getAnimations()
            .filter(animation => animation instanceof CSSAnimation && animation.playState === 'running' && animation.effect.target.closest && animation.effect.target.closest('.k66x'))
            .map(animation => animation.animationName)`;
        // Registra etapas, recorrido del trineo y partículas mientras dura el splash.
        const installProbe = `(() => {
            const overlay = document.querySelector('.k66x');
            const probe = window.splashProbe = { stages: [], xs: [], particles: 0 };
            const record = () => {
                const stage = overlay.dataset.stage;
                if (probe.stages[probe.stages.length - 1] !== stage) probe.stages.push(stage);
            };
            record();
            new MutationObserver(record).observe(overlay, { attributes: true, attributeFilter: ['data-stage'] });
            (function sample() {
                if (!document.documentElement.contains(overlay)) return;
                const sleigh = overlay.querySelector('.k66x-sleigh');
                if (getComputedStyle(sleigh).visibility === 'visible') {
                    const box = sleigh.getBoundingClientRect();
                    probe.xs.push(box.left + box.width / 2);
                }
                const canvas = overlay.querySelector('.k66x-fx');
                if (canvas) probe.particles = Math.max(probe.particles, Number(canvas.dataset.particles));
                requestAnimationFrame(sample);
            })();
            return true;
        })()`;

        async function openWithDoubleClick(message) {
            await clickLogo(2);
            await until(() => evaluate(isOpen), message, 300);
        }

        async function verifyOpenState(width, height) {
            const state = await evaluate(`(() => {
                const overlay = document.querySelector('.k66x');
                const close = overlay.querySelector('.k66x-close');
                const box = close.getBoundingClientRect();
                const style = getComputedStyle(overlay);
                return {
                    role: overlay.getAttribute('role'),
                    modal: overlay.getAttribute('aria-modal'),
                    label: overlay.getAttribute('aria-label'),
                    background: style.backgroundColor,
                    backgroundImage: style.backgroundImage,
                    fixedFullScreen: style.position === 'fixed' && overlay.offsetWidth === innerWidth && overlay.offsetHeight === innerHeight,
                    aboveNavbar: Number(style.zIndex) > Number(getComputedStyle(document.querySelector('.app-navbar')).zIndex || 0),
                    closeTopRight: box.left > innerWidth * 0.85 && box.top < innerHeight * 0.15 && box.right <= innerWidth && box.top >= 0,
                    closeOnTop: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2).closest('.k66x-close') === close,
                    closeLabel: close.getAttribute('aria-label'),
                    focusOnClose: document.activeElement === close,
                    scenes: Array.from(overlay.querySelectorAll('.k66x-scene')).map(scene => scene.dataset.scene),
                    noTextSelected: String(getSelection()).trim() === '',
                    sameUrl: location.pathname.endsWith('/splash.html'),
                    noHorizontalScroll: document.documentElement.scrollWidth <= innerWidth
                };
            })()`);
            assert.deepEqual(state, {
                role: 'dialog', modal: 'true', label: 'Animación navideña de Grupo K66',
                background: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', fixedFullScreen: true, aboveNavbar: true,
                closeTopRight: true, closeOnTop: true, closeLabel: 'Cerrar animación navideña', focusOnClose: true,
                scenes: ['intro', 'graco', 'escocesa', 'bolik'], noTextSelected: true, sameUrl: true, noHorizontalScroll: true
            }, `Estado inicial incorrecto a ${width}x${height}`);

            await until(() => evaluate(`Array.from(document.querySelectorAll('.k66x img:not(.k66x-flyer)')).every(img => img.complete && img.naturalWidth > 0)`),
                `Los logos del splash no cargaron a ${width}px`);
            const canvas = await evaluate(`(() => {
                const canvas = document.querySelector('.k66x-fx');
                const ratio = Math.min(devicePixelRatio || 1, 2);
                return canvas.width === Math.round(innerWidth * ratio) && canvas.height === Math.round(innerHeight * ratio) && getComputedStyle(canvas).pointerEvents === 'none';
            })()`);
            assert.ok(canvas, 'El canvas de partículas debe cubrir la pantalla sin bloquear clics');
            const names = new Set(await evaluate(splashCssAnimations));
            for (const name of ['k66x-lights', 'k66x-twinkle']) {
                assert.ok(names.has(name), `Falta la animación ${name}. Encontradas: ${[...names].join(', ')}`);
            }
        }

        const activeGsapTweens = "gsap.globalTimeline.getChildren(true, true, true).filter(tween => tween.isActive()).length";

        await send('Page.enable');
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await send('Network.enable');
        await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: `
            window.splashErrors = [];
            window.addEventListener('error', event => window.splashErrors.push(event.message || event.target.src || event.target.href || String(event.target.outerHTML).slice(0, 160)), true);
            window.addEventListener('unhandledrejection', event => window.splashErrors.push(String(event.reason)));
            const warn = console.warn;
            console.warn = (...args) => { window.splashErrors.push(args.join(' ')); warn.apply(console, args); };` });

        async function load(width, height, mobile, reduced) {
            await send('Emulation.setEmulatedMedia', { features: reduced ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
            await send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
            await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
            const navigation = await send('Page.navigate', { url: `${pathToFileURL(file).href}?w=${width}&r=${reduced ? 1 : 0}` });
            assert.ok(!navigation.errorText, navigation.errorText);
            await until(() => evaluate(`location.search === '?w=${width}&r=${reduced ? 1 : 0}' && document.readyState === 'complete' && document.querySelector('.app-brand-logo').naturalWidth > 0`),
                `La página no cargó a ${width}px`, 300);
        }

        async function verifyNoErrors(width) {
            assert.deepEqual(await evaluate('window.splashErrors'), [], `Errores en la página a ${width}px`);
        }

        // --- Escritorio ----------------------------------------------------------
        for (const [width, height] of [[1440, 900], [1920, 1080]]) {
            await load(width, height, false, false);
            assert.equal(await evaluate(splashLoaded), false, 'Nada del splash se descarga antes del doble clic');

            // Un clic simple no abre nada ni navega.
            await clickLogo(1);
            await delay(400);
            assert.equal(await evaluate(splashLoaded), false, 'Un clic simple no debe cargar el splash');
            assert.equal(await evaluate("location.pathname.endsWith('/splash.html')"), true, 'El logo ya no debe redirigir');

            // Doble clic: abre y recorre todas las etapas hasta cerrarse sola.
            await openWithDoubleClick(`El doble clic no abrió el splash a ${width}px`);
            await verifyOpenState(width, height);
            assert.equal(await evaluate('K66NavidadSplash.play({})'), false, 'No debe abrir un segundo splash encima');
            assert.equal(await evaluate("document.querySelectorAll('.k66x').length"), 1);

            // Trampa de foco: Tab no sale de la capa.
            await press('Tab', 9);
            assert.equal(await evaluate("document.activeElement.className"), 'k66x-close');

            // Pestaña oculta: la línea de tiempo se pausa y se reanuda.
            const setHidden = hidden => evaluate(`(() => {
                Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} });
                document.dispatchEvent(new Event('visibilitychange'));
                return K66NavidadSplash.timeline.paused();
            })()`);
            assert.equal(await setHidden(true), true, 'Debe pausarse con la pestaña oculta');
            assert.equal(await setHidden(false), false, 'Debe reanudarse al volver a la pestaña');

            const duration = await evaluate('K66NavidadSplash.timeline.duration()');
            assert.ok(duration >= 18 && duration <= 30, `Duración fuera de rango: ${duration}s`);
            await evaluate(installProbe);
            await evaluate('K66NavidadSplash.timeline.timeScale(5); true');
            await until(() => evaluate(isClosed), `El splash no se cerró solo a ${width}px`, 600);
            const probe = await evaluate('window.splashProbe');
            assert.deepEqual(probe.stages, ['intro', 'graco', 'escocesa', 'bolik', 'final'], 'Las etapas deben ir en orden');
            assert.ok(probe.particles >= 250, `La explosión final debe ser abundante: ${probe.particles} partículas`);
            const span = Math.max(...probe.xs) - Math.min(...probe.xs);
            assert.ok(span > width * 0.8, `El trineo debe recorrer la pantalla: ${Math.round(span)}px de ${width}px`);
            assert.ok(probe.xs.some(x => x > width * 0.2 && x < width * 0.8), 'El trineo debe pasar por el centro de la pantalla');

            // Limpieza completa: el foco no queda en un elemento retirado.
            assert.equal(await evaluate("document.activeElement === document.body || document.documentElement.contains(document.activeElement)"), true);
            assert.equal(await evaluate(activeGsapTweens), 0, 'No deben quedar animaciones GSAP activas');
            assert.equal(await evaluate("document.querySelectorAll('script[src*=\"gsap.min.js\"]').length"), 1);

            // Se puede repetir; el ✕ lo cierra a mitad de la animación.
            await openWithDoubleClick('El splash no se pudo repetir');
            await delay(800);
            const [x, y] = await center('.k66x-close');
            await mouse(x, y, 1);
            await until(() => evaluate(isClosed), 'El ✕ no cerró el splash', 200);
            assert.equal(await evaluate(activeGsapTweens), 0, 'Cerrar con ✕ debe detener todo');

            // Y Esc también, devolviendo el foco al control que lo tenía antes de abrir.
            assert.equal(await evaluate(`(() => {
                document.getElementById('previo').focus();
                const loader = document.querySelector('script[src*="navidad-splash-loader.js"]');
                return K66NavidadSplash.play({ origin: document.querySelector('.app-brand-logo'), content: loader.dataset.content });
            })()`), true);
            await until(() => evaluate(isOpen), 'El splash no abrió por tercera vez', 200);
            await delay(500);
            await press('Escape', 27);
            await until(() => evaluate(isClosed), 'Esc no cerró el splash', 200);
            assert.equal(await evaluate('document.activeElement.id'), 'previo', 'El foco debe volver a donde estaba');
            assert.equal(await evaluate("document.querySelectorAll('script[src*=\"gsap.min.js\"], link[href*=\"navidad-splash.css\"]').length"), 2,
                'Los recursos se descargan una sola vez');
            await verifyNoErrors(width);

            if (process.env.SPLASH_SCREENSHOTS) {
                await openWithDoubleClick('El splash no abrió para la captura');
                for (const time of [1.8, 5.5, 10, 14.5, 18.5, 19.6]) {
                    await evaluate(`K66NavidadSplash.timeline.pause().seek(${time}, false); true`);
                    await delay(600);
                    const shot = await send('Page.captureScreenshot', { format: 'png' });
                    fs.writeFileSync(path.join(process.env.SPLASH_SCREENSHOTS, `splash-${width}-${time}.png`), Buffer.from(shot.data, 'base64'));
                }
                await evaluate('K66NavidadSplash.close(); true');
                await until(() => evaluate(isClosed), 'No se cerró tras las capturas', 200);
            }
        }

        // --- Móvil y tableta: la animación no está disponible ---------------------
        for (const [width, height] of [[390, 844], [768, 1024]]) {
            await load(width, height, true, false);
            await clickLogo(2);
            await evaluate("document.querySelector('.app-brand-logo').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); true");
            await delay(800);
            assert.equal(await evaluate(splashLoaded), false, `No debe cargar nada a ${width}px`);
            assert.equal(await evaluate("!!document.querySelector('.k66x')"), false, `No debe abrir el splash a ${width}px`);
            assert.equal(await evaluate("location.pathname.endsWith('/splash.html')"), true);
            await verifyNoErrors(width);
        }

        // --- Movimiento reducido: versión tranquila que también se cierra sola -----
        await load(1440, 900, false, true);
        await openWithDoubleClick('El splash no abrió con movimiento reducido');
        assert.deepEqual(await evaluate(`(() => {
            const overlay = document.querySelector('.k66x');
            return {
                reduced: overlay.dataset.reduced,
                canvas: !!overlay.querySelector('.k66x-fx'),
                drawn: getComputedStyle(overlay.querySelector('.k66x-b-draw')).strokeDashoffset,
                closeVisible: overlay.querySelector('.k66x-close').getBoundingClientRect().width > 0
            };
        })()`), { reduced: 'true', canvas: false, drawn: '0px', closeVisible: true });
        assert.deepEqual(await evaluate(splashCssAnimations), [], 'Sin animaciones CSS con movimiento reducido');
        await evaluate(installProbe);
        await evaluate('K66NavidadSplash.timeline.timeScale(4); true');
        await until(() => evaluate(isClosed), 'La versión reducida no se cerró sola', 400);
        const reducedProbe = await evaluate('window.splashProbe');
        assert.deepEqual(reducedProbe.stages, ['intro', 'graco', 'escocesa', 'bolik', 'final']);
        assert.deepEqual(reducedProbe.xs, [], 'El trineo no vuela con movimiento reducido');
        await verifyNoErrors(1440);
    } finally {
        socket?.close();
        chrome.kill();
        await closed;
        assert.equal(path.dirname(path.resolve(tempDir)), path.resolve(os.tmpdir()));
        fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
    }
});
