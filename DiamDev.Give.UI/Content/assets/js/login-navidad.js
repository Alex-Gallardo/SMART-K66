(function () {
    'use strict';

    var snow = document.querySelector('.login-aurora-snow');
    var pointerMotion = window.matchMedia('(any-pointer: fine) and (prefers-reduced-motion: no-preference)');
    var frame = 0;
    var offsetX = 0;
    var offsetY = 0;

    function paint() {
        frame = 0;
        snow.style.setProperty('--snow-x', offsetX + 'px');
        snow.style.setProperty('--snow-y', offsetY + 'px');
    }

    function reset() {
        window.cancelAnimationFrame(frame);
        offsetX = 0;
        offsetY = 0;
        paint();
    }

    window.addEventListener('pointermove', function (event) {
        if (!pointerMotion.matches || event.pointerType !== 'mouse') {
            return;
        }

        offsetX = (event.clientX / window.innerWidth - .5) * 44;
        offsetY = (event.clientY / window.innerHeight - .5) * 34;

        if (!frame) {
            frame = window.requestAnimationFrame(paint);
        }
    }, { passive: true });

    document.documentElement.addEventListener('pointerleave', reset);
    window.addEventListener('blur', reset);
    pointerMotion.addEventListener('change', reset);
}());
