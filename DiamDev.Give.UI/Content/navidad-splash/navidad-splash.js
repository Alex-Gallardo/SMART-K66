/* =========================================================================
   SPLASH NAVIDEÑO K66 · orquestador
   Arma la capa, dirige la línea de tiempo GSAP y limpia todo al cerrar.
   API: window.K66NavidadSplash.play({ origin, content }) / close()
   ========================================================================= */
(function () {
    'use strict';

    var gsap = window.gsap;
    var escenas = window.K66NavidadEscenas;
    if (!gsap || !escenas) {
        throw new Error('Faltan GSAP o las escenas del splash navideño.');
    }
    if (window.MotionPathPlugin) {
        gsap.registerPlugin(window.MotionPathPlugin);
    }

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var SCENE_LENGTH = 4.1;   // segundos que se ve cada escena de marca
    var INTRO_LENGTH = 2.3;
    var WIPE = 0.9;           // la cinta tapa el marco a la mitad del barrido
    var state = null;

    function el(tag, className, html) {
        var node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (html) {
            node.innerHTML = html;
        }
        return node;
    }

    function random(min, max) {
        return min + Math.random() * (max - min);
    }

    function pick(list) {
        return list[Math.floor(Math.random() * list.length)];
    }

    /* ---------------------------------------------------------------------
       Partículas en canvas: confeti, estrellas, caramelos, chispas y nieve
       --------------------------------------------------------------------- */
    function createFx(canvas, colors) {
        var ctx = canvas.getContext('2d');
        var particles = [];
        var width = 0;
        var height = 0;
        var snowTarget = 0;
        var snowCount = 0;
        var trail = null;
        var frame = 0;
        var last = 0;
        var running = false;
        var MAX = 900;

        function resize() {
            var ratio = Math.min(window.devicePixelRatio || 1, 2);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        }

        function add(particle) {
            if (particles.length < MAX) {
                particle.phase = particle.phase || Math.random() * Math.PI * 2;
                particle.rot = particle.rot || Math.random() * Math.PI * 2;
                particle.max = particle.life;
                particles.push(particle);
                if (particle.type === 'snow') {
                    snowCount++;
                }
            }
        }

        function spawnSnow(top) {
            add({
                type: 'snow', x: Math.random() * width, y: top ? -10 : Math.random() * height,
                vx: random(-0.3, 0.3), vy: random(0.7, 1.9), g: 0, drag: 1, sway: random(0.3, 1.1),
                size: random(1.6, 4.2), life: 2000, vr: 0, color: '#fff'
            });
        }

        function burst(x, y, count) {
            for (var i = 0; i < count; i++) {
                var angle = Math.random() * Math.PI * 2;
                var speed = random(3, 15);
                var roll = Math.random();
                add({
                    type: roll < 0.55 ? 'confetti' : roll < 0.72 ? 'star' : roll < 0.86 ? 'dot' : 'candy',
                    x: x, y: y,
                    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 3,
                    g: 0.16, drag: 0.982, sway: 0, size: random(7, 15), vr: random(-0.2, 0.2),
                    life: random(140, 230), color: pick(colors)
                });
            }
        }

        function emitTrail(k) {
            if (!trail) {
                return;
            }
            var rect = trail.element.getBoundingClientRect();
            if (!rect.width) {
                return;
            }
            var x = rect.left + rect.width * (trail.side === 'left' ? 0.08 : 0.92);
            var y = rect.top + rect.height * 0.7;
            var amount = Math.ceil(3 * k);
            for (var i = 0; i < amount; i++) {
                add({
                    type: Math.random() < 0.18 ? 'star' : 'spark',
                    x: x + random(-10, 10), y: y + random(-14, 14),
                    vx: random(-1.2, 1.2), vy: random(-0.8, 1.2), g: 0.03, drag: 0.97, sway: 0,
                    size: random(2.5, 6), vr: random(-0.1, 0.1), life: random(40, 75),
                    color: pick(['#fff6c8', '#ffd23f', '#ffffff', '#ffb3c6'])
                });
            }
        }

        function drawStar(size) {
            ctx.beginPath();
            for (var i = 0; i < 10; i++) {
                var radius = i % 2 ? size * 0.45 : size;
                var angle = i * Math.PI / 5 - Math.PI / 2;
                ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
            }
            ctx.closePath();
            ctx.fill();
        }

        function draw(p) {
            ctx.globalAlpha = Math.min(1, p.life / 30);
            ctx.fillStyle = p.color;
            switch (p.type) {
                case 'snow':
                    // Contorno azulado para que la nieve se vea también sobre fondos claros.
                    ctx.globalAlpha = 0.9;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(110, 150, 205, .6)';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                    return;
                case 'dot':
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size * 0.45, 0, Math.PI * 2);
                    ctx.fill();
                    return;
                case 'spark':
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.globalCompositeOperation = 'source-over';
                    return;
            }
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            if (p.type === 'confetti') {
                ctx.scale(1, Math.cos(p.phase * 3));
                ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
            } else if (p.type === 'star') {
                drawStar(p.size * 0.7);
            } else if (p.type === 'candy') {
                var r = p.size * 0.6;
                ctx.fillStyle = '#fff';
                ctx.beginPath();
                ctx.arc(0, 0, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#e5263f';
                for (var i = 0; i < 3; i++) {
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.arc(0, 0, r, i * 2.09, i * 2.09 + 1);
                    ctx.closePath();
                    ctx.fill();
                }
            }
            ctx.restore();
        }

        function tick(now) {
            if (!running) {
                return;
            }
            var k = last ? Math.min((now - last) / 16.67, 3) : 1;
            last = now;
            emitTrail(k);
            if (snowCount < snowTarget && Math.random() < 0.6 * k) {
                spawnSnow(true);
            }
            ctx.clearRect(0, 0, width, height);
            for (var i = particles.length - 1; i >= 0; i--) {
                var p = particles[i];
                p.vx *= Math.pow(p.drag, k);
                p.vy = p.vy * Math.pow(p.drag, k) + p.g * k;
                p.phase += 0.05 * k;
                p.x += (p.vx + Math.sin(p.phase) * p.sway) * k;
                p.y += p.vy * k;
                p.rot += p.vr * k;
                p.life -= k;
                if (p.life <= 0 || p.y > height + 40 || p.x < -80 || p.x > width + 80) {
                    if (p.type === 'snow') {
                        snowCount--;
                    }
                    particles.splice(i, 1);
                    continue;
                }
                draw(p);
            }
            ctx.globalAlpha = 1;
            canvas.setAttribute('data-particles', particles.length);
            frame = window.requestAnimationFrame(tick);
        }

        resize();
        window.addEventListener('resize', resize);

        return {
            start: function () {
                if (!running) {
                    running = true;
                    last = 0;
                    frame = window.requestAnimationFrame(tick);
                }
            },
            stop: function () {
                running = false;
                window.cancelAnimationFrame(frame);
                window.removeEventListener('resize', resize);
                particles.length = 0;
            },
            burst: burst,
            snow: function (target, prefill) {
                snowTarget = target;
                for (var i = 0; prefill && i < target / 2; i++) {
                    spawnSnow(false);
                }
            },
            trail: function (element, side) {
                trail = element ? { element: element, side: side } : null;
            },
            size: function () {
                return { width: width, height: height };
            }
        };
    }

    /* ---------------------------------------------------------------------
       Construcción de la capa
       --------------------------------------------------------------------- */
    function build(options, reduced) {
        var content = options.content || '/Content/';
        var logos = {
            k66: (options.origin && (options.origin.currentSrc || options.origin.src)) || content + 'assets/images/logo.png',
            graco: content + 'img/logos/LogoGraco.svg',
            escocesa: content + 'img/logos/LogoEscocesa.svg',
            bolik: content + 'img/logos/logoBolik.svg'
        };
        var ctx = { logos: logos, content: content };
        var scenes = [escenas.intro].concat(escenas.scenes);

        var overlay = el('div', 'k66x');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Animación navideña de Grupo K66');
        overlay.setAttribute('data-stage', 'intro');
        if (reduced) {
            overlay.setAttribute('data-reduced', 'true');
        }
        overlay.innerHTML = escenas.sprite();

        var canvas = null;
        if (!reduced) {
            canvas = el('canvas', 'k66x-fx');
            canvas.setAttribute('aria-hidden', 'true');
            canvas.setAttribute('data-particles', '0');
            overlay.appendChild(canvas);
        }

        var stage = el('div', 'k66x-stage');
        stage.appendChild(el('div', 'k66x-frame-lights'));
        var frame = el('div', 'k66x-frame');
        var sceneNodes = scenes.map(function (scene) {
            var node = el('section', 'k66x-scene', scene.markup(ctx));
            node.setAttribute('data-scene', scene.id);
            frame.appendChild(node);
            return node;
        });
        var wipe = el('div', 'k66x-wipe');
        frame.appendChild(wipe);
        stage.appendChild(frame);

        var caption = el('div', 'k66x-caption',
            '<span class="k66x-caption-logo"><img alt=""></span>' +
            '<span class="k66x-caption-title"></span>' +
            '<span class="k66x-steps">' + scenes.map(function () { return '<span></span>'; }).join('') + '</span>');
        stage.appendChild(caption);
        overlay.appendChild(stage);

        var flash = el('div', 'k66x-flash');
        var ring = el('div', 'k66x-ring');
        overlay.appendChild(flash);
        overlay.appendChild(ring);

        var message = el('div', 'k66x-message',
            '<h2 class="k66x-message-title">¡Feliz Navidad!</h2>' +
            '<p class="k66x-message-sub">y un próspero 2027</p>' +
            '<div class="k66x-message-logos">' +
                '<img src="' + logos.bolik + '" alt="Bolik">' +
                '<img src="' + logos.escocesa + '" alt="Escocesa">' +
                '<img src="' + logos.graco + '" alt="Graco Pack">' +
            '</div>' +
            '<p class="k66x-message-sign">Equipo de Sistemas </p>');
        overlay.appendChild(message);

        var sleigh = el('div', 'k66x-sleigh', '<div class="k66x-sleigh-flip">' + escenas.sleigh() + '</div>');
        overlay.appendChild(sleigh);

        var close = el('button', 'k66x-close', '<span aria-hidden="true">&times;</span>');
        close.type = 'button';
        close.setAttribute('aria-label', 'Cerrar animación navideña');
        close.title = 'Cerrar';
        overlay.appendChild(close);

        return {
            overlay: overlay, canvas: canvas, stage: stage, frame: frame, wipe: wipe,
            scenes: scenes, sceneNodes: sceneNodes, caption: caption, flash: flash, ring: ring,
            message: message, sleigh: sleigh, close: close, logos: logos
        };
    }

    function showScene(ui, index) {
        var scene = ui.scenes[index];
        ui.sceneNodes.forEach(function (node, i) {
            node.classList.toggle('is-active', i === index);
        });
        ui.overlay.setAttribute('data-stage', scene.id);
        ui.caption.querySelector('img').src = ui.logos[scene.logo];
        ui.caption.querySelector('.k66x-caption-title').textContent = scene.caption;
        var dots = ui.caption.querySelectorAll('.k66x-steps span');
        for (var i = 0; i < dots.length; i++) {
            dots[i].classList.toggle('is-active', i === index);
        }
    }

    /* ---------------------------------------------------------------------
       Líneas de tiempo
       --------------------------------------------------------------------- */
    function fullTimeline(ui, fx, origin) {
        var tl = gsap.timeline({ paused: true });
        var size = fx.size();
        var W = size.width;
        var H = size.height;

        gsap.set([ui.stage, ui.message], { xPercent: -50, yPercent: -50, x: 0, y: 0 });
        gsap.set(ui.wipe, { x: 0, xPercent: -110, skewX: -14 });
        gsap.set(ui.sleigh, { xPercent: -50, yPercent: -50, x: -W, y: H / 2 });

        // Apertura: el logo del navbar vuela al centro y se convierte en el escenario.
        tl.from(ui.overlay, { opacity: 0, duration: 0.3 }, 0);
        tl.call(function () { fx.start(); fx.snow(70, true); }, null, 0);
        var rect = origin && origin.getBoundingClientRect();
        if (rect && rect.width) {
            var flyer = el('img', 'k66x-flyer');
            flyer.src = ui.logos.k66;
            flyer.alt = '';
            flyer.style.width = rect.width + 'px';
            flyer.style.height = rect.height + 'px';
            ui.overlay.appendChild(flyer);
            gsap.set(flyer, { x: rect.left, y: rect.top, transformOrigin: '50% 50%' });
            tl.to(flyer, { x: W / 2 - rect.width / 2, y: H / 2 - rect.height / 2, scale: 3.2, rotation: 360, duration: 0.75, ease: 'power3.inOut' }, 0)
              .to(flyer, { scale: 6, opacity: 0, duration: 0.3, ease: 'power1.in' }, 0.7);
        }
        tl.fromTo(ui.stage, { scale: 0.08, rotation: -8, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.8, ease: 'back.out(1.5)', immediateRender: true }, 0.55)
          .from(ui.caption, { opacity: 0, y: 30, duration: 0.4 }, 1);
        tl.call(showScene, [ui, 0], 0);
        tl.call(function () { fx.burst(W / 2, H / 2, 90); }, null, 0.75);

        var t = 0.6;
        tl.add(ui.scenes[0].animate(ui.sceneNodes[0], gsap), t);
        t += INTRO_LENGTH;

        // Escenas de marca separadas por la cinta de regalo.
        for (var i = 1; i < ui.scenes.length; i++) {
            tl.fromTo(ui.wipe, { xPercent: -110 }, { xPercent: 110, duration: WIPE, ease: 'power2.inOut', immediateRender: false }, t);
            t += WIPE / 2;
            tl.call(showScene, [ui, i], t);
            tl.fromTo(ui.caption.querySelector('.k66x-caption-title'), { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, immediateRender: false }, t);
            tl.add(ui.scenes[i].animate(ui.sceneNodes[i], gsap), t);
            t += SCENE_LENGTH;
        }

        // Gran final: el escenario se recoge, estalla y aparece el trineo.
        var F = t;
        tl.to(ui.stage, { scale: 0, rotation: -25, opacity: 0, duration: 0.6, ease: 'back.in(1.6)' }, F)
          .call(function () {
              ui.overlay.setAttribute('data-stage', 'final');
              fx.burst(W / 2, H / 2, 360);
              fx.snow(170, false);
          }, null, F + 0.55)
          .fromTo(ui.flash, { opacity: 1 }, { opacity: 0, duration: 1, ease: 'power2.out', immediateRender: false }, F + 0.55)
          .fromTo(ui.ring, { scale: 0.2, opacity: 1 }, { scale: 7, opacity: 0, duration: 1.1, ease: 'power2.out', immediateRender: false }, F + 0.55)
          .fromTo(ui.message, { scale: 0.3, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.8, ease: 'back.out(1.8)', immediateRender: false }, F + 0.85)
          .from(ui.message.querySelectorAll('.k66x-message-logos img'), { y: 30, opacity: 0, duration: 0.4, stagger: 0.12, ease: 'back.out(2)' }, F + 1.3)
          .call(function () { fx.burst(W * 0.18, H * 0.3, 110); fx.burst(W * 0.82, H * 0.3, 110); }, null, F + 2.4)
          .call(function () { fx.burst(W * 0.3, H * 0.75, 90); fx.burst(W * 0.7, H * 0.75, 90); }, null, F + 4.6);

        // Primera pasada: de izquierda a derecha por la parte baja.
        tl.set(ui.sleigh, { autoAlpha: 1, scale: 1, rotation: -6 }, F + 1.1)
          .call(function () { fx.trail(ui.sleigh, 'left'); }, null, F + 1.1)
          .to(ui.sleigh, {
              duration: 2.9, ease: 'none',
              motionPath: { path: [
                  { x: -0.25 * W, y: 0.86 * H }, { x: 0.2 * W, y: 0.7 * H }, { x: 0.5 * W, y: 0.82 * H },
                  { x: 0.82 * W, y: 0.5 * H }, { x: 1.3 * W, y: 0.3 * H }
              ], curviness: 1.25 }
          }, F + 1.1);

        // Segunda pasada: de vuelta por arriba, más pequeño, como si se alejara.
        tl.set(ui.sleigh.firstChild, { scaleX: -1 }, F + 4)
          .set(ui.sleigh, { scale: 0.7, rotation: 5 }, F + 4)
          .call(function () { fx.trail(ui.sleigh, 'right'); }, null, F + 4)
          .to(ui.sleigh, {
              duration: 2.7, ease: 'none',
              motionPath: { path: [
                  { x: 1.3 * W, y: 0.16 * H }, { x: 0.72 * W, y: 0.24 * H }, { x: 0.32 * W, y: 0.1 * H }, { x: -0.3 * W, y: 0.2 * H }
              ], curviness: 1.25 }
          }, F + 4)
          .call(function () { fx.trail(null); }, null, F + 6.7)
          .set(ui.sleigh, { autoAlpha: 0 }, F + 6.7);

        // Despedida.
        tl.to(ui.message, { scale: 0.85, autoAlpha: 0, duration: 0.5, ease: 'power2.in' }, F + 6.6)
          .call(function () { fx.snow(0); }, null, F + 6.6)
          .to(ui.overlay, { opacity: 0, duration: 0.6 }, F + 6.9);
        return tl;
    }

    function reducedTimeline(ui) {
        var tl = gsap.timeline({ paused: true });
        gsap.set([ui.stage, ui.message], { xPercent: -50, yPercent: -50, x: 0, y: 0 });
        // Sin trazos animados: el dibujo de la pizarra se muestra completo.
        var drawn = ui.overlay.querySelectorAll('.k66x-b-draw');
        for (var d = 0; d < drawn.length; d++) {
            drawn[d].style.strokeDashoffset = '0';
        }

        tl.from(ui.overlay, { opacity: 0, duration: 0.4 }, 0)
          .call(showScene, [ui, 0], 0);
        var t = 2.4;
        for (var i = 1; i < ui.scenes.length; i++) {
            tl.to(ui.frame, { opacity: 0, duration: 0.3 }, t)
              .call(showScene, [ui, i], t + 0.3)
              .to(ui.frame, { opacity: 1, duration: 0.3 }, t + 0.3);
            t += 2.6;
        }
        tl.to(ui.stage, { opacity: 0, duration: 0.4 }, t)
          .call(function () { ui.overlay.setAttribute('data-stage', 'final'); }, null, t + 0.4)
          .fromTo(ui.message, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, immediateRender: false }, t + 0.4)
          .to(ui.overlay, { opacity: 0, duration: 0.5 }, t + 3.2);
        return tl;
    }

    /* ---------------------------------------------------------------------
       Ciclo de vida
       --------------------------------------------------------------------- */
    function teardown() {
        if (!state) {
            return;
        }
        var current = state;
        state = null;
        current.tl.kill();
        gsap.killTweensOf(current.ui.overlay);
        if (current.fx) {
            current.fx.stop();
        }
        document.removeEventListener('keydown', current.onKey, true);
        document.removeEventListener('visibilitychange', current.onVisibility);
        if (current.ui.overlay.parentNode) {
            current.ui.overlay.parentNode.removeChild(current.ui.overlay);
        }
        var target = current.returnFocus;
        if (target && target !== document.body && typeof target.focus === 'function' && document.documentElement.contains(target)) {
            try {
                target.focus({ preventScroll: true });
            } catch (error) {
                target.focus();
            }
        }
    }

    function close() {
        if (!state || state.closing) {
            return;
        }
        state.closing = true;
        state.tl.pause();
        gsap.to(state.ui.overlay, { opacity: 0, duration: 0.35, ease: 'power1.out', onComplete: teardown });
    }

    function play(options) {
        if (state) {
            return false;
        }
        options = options || {};
        var reduced = reducedMotion.matches;
        var ui = build(options, reduced);
        var fx = ui.canvas ? createFx(ui.canvas, escenas.colors) : null;

        state = {
            ui: ui,
            fx: fx,
            closing: false,
            returnFocus: document.activeElement,
            tl: null,
            onKey: function (event) {
                if (event.key === 'Escape' || event.key === 'Esc') {
                    event.preventDefault();
                    close();
                } else if (event.key === 'Tab') {
                    // El único control de la capa es el botón cerrar.
                    event.preventDefault();
                    ui.close.focus();
                }
            },
            onVisibility: function () {
                if (!state || state.closing) {
                    return;
                }
                if (document.hidden) {
                    state.tl.pause();
                } else {
                    state.tl.resume();
                }
            }
        };

        document.body.appendChild(ui.overlay);
        if (fx) {
            // El canvas toma su tamaño ya insertado en la página.
            state.tl = fullTimeline(ui, fx, options.origin);
        } else {
            state.tl = reducedTimeline(ui);
        }
        state.tl.eventCallback('onComplete', teardown);

        ui.close.addEventListener('click', close);
        document.addEventListener('keydown', state.onKey, true);
        document.addEventListener('visibilitychange', state.onVisibility);
        try {
            ui.close.focus({ preventScroll: true });
        } catch (error) {
            ui.close.focus();
        }
        state.tl.play(0);
        return true;
    }

    window.K66NavidadSplash = {
        play: play,
        close: close,
        get isOpen() {
            return !!state;
        },
        get timeline() {
            return state ? state.tl : null;
        }
    };
}());
