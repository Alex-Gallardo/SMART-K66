/* =========================================================================
   LOGIN NAVIDEÑO · comportamiento
   - Nieve en canvas con 3 capas de profundidad y viento según el cursor.
   - Parallax sutil del cielo y el paisaje.
   - Mostrar/ocultar contraseña y aviso de Bloq Mayús.
   - Estado de carga en el botón y sacudida suave si hay errores.
   Respeta prefers-reduced-motion y se pausa con la pestaña oculta.
   ========================================================================= */
(function () {
    'use strict';

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var finePointer = window.matchMedia('(any-pointer: fine)');

    function onMediaChange(query, handler) {
        if (query.addEventListener) {
            query.addEventListener('change', handler);
        } else if (query.addListener) {
            query.addListener(handler);
        }
    }

    function randomBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    /* ---------------------------------------------------------------------
       Nieve
       --------------------------------------------------------------------- */
    var scene = document.querySelector('.xmas-scene');
    var canvas = document.getElementById('xmasSnow');
    var context = canvas && canvas.getContext ? canvas.getContext('2d') : null;
    var snow = { flakes: [], width: 0, height: 0, frame: 0, last: 0, wind: 0, windTarget: 0, running: false };
    var LAYERS = [
        { radius: [0.6, 1.4], speed: 20, alpha: 0.45, sway: 6 },
        { radius: [1.4, 2.4], speed: 34, alpha: 0.7, sway: 10 },
        { radius: [2.4, 3.8], speed: 54, alpha: 0.9, sway: 16 }
    ];

    function flakeCount() {
        var area = snow.width * snow.height;
        return Math.round(Math.max(50, Math.min(snow.width < 768 ? 80 : 170, area / 8500)));
    }

    function createFlake(anywhere) {
        var pick = Math.random();
        var depth = pick < 0.55 ? 0 : pick < 0.88 ? 1 : 2;
        var layer = LAYERS[depth];
        return {
            depth: depth,
            x: Math.random() * snow.width,
            y: anywhere ? Math.random() * snow.height : -randomBetween(4, 40),
            r: randomBetween(layer.radius[0], layer.radius[1]),
            speed: layer.speed * randomBetween(0.8, 1.2),
            sway: layer.sway * randomBetween(0.6, 1.2),
            phase: Math.random() * Math.PI * 2,
            spin: randomBetween(0.4, 1.1),
            alpha: layer.alpha * randomBetween(0.8, 1)
        };
    }

    function drawSnow() {
        context.clearRect(0, 0, snow.width, snow.height);
        context.fillStyle = '#ffffff';
        for (var i = 0; i < snow.flakes.length; i++) {
            var flake = snow.flakes[i];
            context.globalAlpha = flake.alpha;
            context.beginPath();
            context.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
            context.fill();
        }
        context.globalAlpha = 1;
    }

    function resizeSnow() {
        var ratio = Math.min(window.devicePixelRatio || 1, 2);
        snow.width = window.innerWidth;
        snow.height = window.innerHeight;
        canvas.width = Math.round(snow.width * ratio);
        canvas.height = Math.round(snow.height * ratio);
        context.setTransform(ratio, 0, 0, ratio, 0, 0);

        var count = flakeCount();
        while (snow.flakes.length < count) {
            snow.flakes.push(createFlake(true));
        }
        snow.flakes.length = count;
        canvas.setAttribute('data-flakes', String(count));

        if (!snow.running) {
            drawSnow();
        }
    }

    function stepSnow(now) {
        var delta = Math.min((now - snow.last) / 1000, 0.05);
        snow.last = now;
        snow.wind += (snow.windTarget - snow.wind) * Math.min(1, delta * 1.5);

        for (var i = 0; i < snow.flakes.length; i++) {
            var flake = snow.flakes[i];
            flake.phase += delta * flake.spin;
            flake.y += flake.speed * delta;
            flake.x += (Math.sin(flake.phase) * flake.sway + snow.wind * (flake.depth + 1) * 14) * delta;

            if (flake.y - flake.r > snow.height) {
                snow.flakes[i] = createFlake(false);
            } else if (flake.x > snow.width + 10) {
                flake.x = -10;
            } else if (flake.x < -10) {
                flake.x = snow.width + 10;
            }
        }

        drawSnow();
        snow.frame = window.requestAnimationFrame(stepSnow);
    }

    function startSnow() {
        if (!context || snow.running || reducedMotion.matches || document.hidden) {
            return;
        }
        snow.running = true;
        snow.last = performance.now();
        snow.frame = window.requestAnimationFrame(stepSnow);
        canvas.setAttribute('data-state', 'running');
    }

    function stopSnow() {
        if (!context) {
            return;
        }
        window.cancelAnimationFrame(snow.frame);
        snow.running = false;
        drawSnow();
        canvas.setAttribute('data-state', reducedMotion.matches ? 'static' : 'paused');
    }

    if (context) {
        resizeSnow();
        stopSnow();
        startSnow();

        var resizeTimer = 0;
        window.addEventListener('resize', function () {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(resizeSnow, 120);
        });

        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                stopSnow();
            } else {
                startSnow();
            }
        });

        onMediaChange(reducedMotion, function () {
            if (reducedMotion.matches) {
                stopSnow();
            } else {
                startSnow();
            }
        });
    }

    /* ---------------------------------------------------------------------
       Parallax y viento según el cursor
       --------------------------------------------------------------------- */
    var pointer = { x: 0, y: 0, frame: 0 };

    function paintParallax() {
        pointer.frame = 0;
        if (scene) {
            scene.style.setProperty('--px', pointer.x.toFixed(3));
            scene.style.setProperty('--py', pointer.y.toFixed(3));
        }
        snow.windTarget = pointer.x * 1.2;
    }

    function resetParallax() {
        window.cancelAnimationFrame(pointer.frame);
        pointer.x = 0;
        pointer.y = 0;
        paintParallax();
    }

    window.addEventListener('pointermove', function (event) {
        if (event.pointerType !== 'mouse' || !finePointer.matches || reducedMotion.matches) {
            return;
        }
        pointer.x = (event.clientX / window.innerWidth - 0.5) * 2;
        pointer.y = (event.clientY / window.innerHeight - 0.5) * 2;
        if (!pointer.frame) {
            pointer.frame = window.requestAnimationFrame(paintParallax);
        }
    }, { passive: true });

    document.documentElement.addEventListener('pointerleave', resetParallax);
    window.addEventListener('blur', resetParallax);
    onMediaChange(reducedMotion, resetParallax);

    /* ---------------------------------------------------------------------
       Contraseña: mostrar/ocultar y Bloq Mayús
       --------------------------------------------------------------------- */
    var password = document.getElementById('Password');
    var eye = document.querySelector('.xmas-eye');
    var caps = document.querySelector('.xmas-caps');

    function setPasswordVisible(visible) {
        if (!password || !eye) {
            return;
        }
        var label = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
        var icon = eye.querySelector('i');
        password.type = visible ? 'text' : 'password';
        eye.setAttribute('aria-pressed', visible ? 'true' : 'false');
        eye.setAttribute('aria-label', label);
        eye.setAttribute('title', label);
        if (icon) {
            icon.className = visible ? 'icon-eye-close' : 'icon-eye-open';
        }
    }

    if (password && eye) {
        eye.addEventListener('click', function () {
            setPasswordVisible(password.type === 'password');
            password.focus();
            var end = password.value.length;
            try {
                password.setSelectionRange(end, end);
            } catch (ignore) { /* algunos navegadores no lo permiten en type=password */ }
        });
    }

    function updateCaps(event) {
        if (caps && event.getModifierState) {
            caps.hidden = !event.getModifierState('CapsLock');
        }
    }

    if (password && caps) {
        password.addEventListener('keydown', updateCaps);
        password.addEventListener('keyup', updateCaps);
        password.addEventListener('blur', function () {
            caps.hidden = true;
        });
    }

    /* ---------------------------------------------------------------------
       Envío: estado de carga o sacudida suave si hay errores
       --------------------------------------------------------------------- */
    var card = document.querySelector('.box-login');
    var submit = document.querySelector('.xmas-submit');
    var submitLabel = submit ? submit.querySelector('.xmas-submit-label') : null;
    var submitText = submitLabel ? submitLabel.textContent : '';

    function shakeCard() {
        if (!card || reducedMotion.matches) {
            return;
        }
        card.classList.remove('is-shaking');
        void card.offsetWidth;
        card.classList.add('is-shaking');
    }

    if (card) {
        card.addEventListener('animationend', function (event) {
            if (event.target === card && event.animationName === 'xmas-shake') {
                card.classList.remove('is-shaking');
            }
        });
    }

    function setLoading(loading) {
        if (!submit) {
            return;
        }
        submit.classList.toggle('is-loading', loading);
        submit.setAttribute('aria-busy', loading ? 'true' : 'false');
        if (submitLabel) {
            submitLabel.textContent = loading ? 'Ingresando\u2026' : submitText;
        }
    }

    // Se registra con jQuery.ready para ejecutarse después de la validación existente.
    if (window.jQuery) {
        window.jQuery(function ($) {
            var $form = $('#formaprincipal');
            $form.on('submit', function () {
                if (typeof $form.valid === 'function' && !$form.valid()) {
                    shakeCard();
                    return;
                }
                setPasswordVisible(false);
                setLoading(true);
            });
        });
    }

    // Al volver con el botón "atrás" (bfcache) el botón no debe quedar cargando.
    window.addEventListener('pageshow', function (event) {
        if (event.persisted) {
            setLoading(false);
        }
    });
}());
