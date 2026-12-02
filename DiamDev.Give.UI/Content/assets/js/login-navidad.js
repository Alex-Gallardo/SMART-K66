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

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function randomBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    function glowPosition(x, y) {
        return 'translate(' + x + 'vw, ' + y + 'vh) translate(-50%, -50%)';
    }

    function animateGlow(glow) {
        var style = window.getComputedStyle(glow);
        var startX = parseFloat(style.getPropertyValue('--glow-x'));
        var startY = parseFloat(style.getPropertyValue('--glow-y'));
        var left = Math.max(8, startX - 24);
        var right = Math.min(92, startX + 24);
        var top = Math.max(13, startY - 24);
        var bottom = Math.min(88, startY + 24);
        var movement;

        function move(x, y) {
            var nextX;
            var nextY;
            do {
                nextX = randomBetween(left, right);
                nextY = randomBetween(top, bottom);
            } while (Math.hypot(nextX - x, nextY - y) < 17);

            movement = glow.animate([
                { transform: glowPosition(x, y) },
                { transform: glowPosition(nextX, nextY) }
            ], { duration: randomBetween(4600, 7500), easing: 'ease-in-out', fill: 'forwards' });

            movement.onfinish = function (event) {
                var finished = event.target;
                if (movement === finished && !reducedMotion.matches) {
                    move(nextX, nextY);
                    finished.cancel();
                }
            };
        }

        function applyMotionPreference() {
            if (reducedMotion.matches) {
                if (movement) {
                    movement.cancel();
                    movement = null;
                }
            } else if (!movement) {
                move(startX, startY);
            }
        }

        reducedMotion.addEventListener('change', applyMotionPreference);
        applyMotionPreference();
    }

    if (typeof Element.prototype.animate === 'function') {
        document.querySelectorAll('.login-aurora-glow').forEach(animateGlow);
    }
}());
