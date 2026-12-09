/* =========================================================================
   SPLASH NAVIDEÑO K66 · cargador
   Siempre presente en _Layout. Pesa poco y no descarga nada hasta que el
   usuario hace doble clic en el logo del navbar en un equipo de escritorio.
   ========================================================================= */
(function () {
    'use strict';

    var script = document.currentScript;
    var logo = document.querySelector('.app-brand-logo');
    if (!script || !logo) {
        return;
    }

    var content = script.getAttribute('data-content') || '/Content/';
    var version = script.getAttribute('data-version') || '1';
    // Mismo punto de corte de escritorio que ui-shell.css, y solo con mouse.
    var desktop = window.matchMedia('(min-width: 1025px) and (hover: hover) and (pointer: fine)');
    var loading = null;

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var element = document.createElement('script');
            element.src = src;
            element.async = false;
            element.onload = resolve;
            element.onerror = function () { reject(new Error('No se pudo cargar ' + src)); };
            document.head.appendChild(element);
        });
    }

    function loadStyle(href) {
        return new Promise(function (resolve, reject) {
            var element = document.createElement('link');
            element.rel = 'stylesheet';
            element.href = href;
            element.onload = resolve;
            element.onerror = function () { reject(new Error('No se pudo cargar ' + href)); };
            document.head.appendChild(element);
        });
    }

    function loadSplash() {
        if (!loading) {
            var splash = content + 'navidad-splash/';
            var gsapBase = content + 'assets/plugins/gsap/';
            loading = Promise.all([
                loadStyle(splash + 'navidad-splash.css?v=' + version),
                loadScript(gsapBase + 'gsap.min.js'),
                loadScript(gsapBase + 'MotionPathPlugin.min.js'),
                loadScript(splash + 'navidad-splash-escenas.js?v=' + version),
                loadScript(splash + 'navidad-splash.js?v=' + version)
            ]).catch(function (error) {
                loading = null;
                throw error;
            });
        }
        return loading;
    }

    // Evita que el doble clic seleccione texto del navbar o arrastre la imagen.
    logo.setAttribute('draggable', 'false');
    logo.addEventListener('mousedown', function (event) {
        if (event.detail > 1) {
            event.preventDefault();
        }
    });

    logo.addEventListener('dblclick', function (event) {
        if (!desktop.matches) {
            return;
        }
        event.preventDefault();
        loadSplash().then(function () {
            window.K66NavidadSplash.play({ origin: logo, content: content });
        }).catch(function (error) {
            if (window.console) {
                window.console.warn('[Splash navideño]', error);
            }
        });
    });
}());
