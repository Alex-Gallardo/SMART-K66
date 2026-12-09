/* =========================================================================
   SPLASH NAVIDEÑO K66 · escenas
   Ilustraciones SVG (lienzo 1600x900) y la línea de tiempo GSAP de cada una.
   Convención: un <g transform> externo posiciona y un <g class> interno se
   anima, así GSAP nunca pelea con el transform de posición.
   ========================================================================= */
(function () {
    'use strict';

    var COLORS = ['#ff3b5c', '#ffd23f', '#3ddc97', '#4cc9f0', '#f72585', '#ff8c42', '#b388ff'];

    // Pseudoaleatorio determinista: misma escena en cada reproducción.
    function seeded(seed) {
        var value = seed;
        return function () {
            value = (value * 9301 + 49297) % 233280;
            return value / 233280;
        };
    }

    function repeat(count, render) {
        var html = '';
        for (var i = 0; i < count; i++) {
            html += render(i);
        }
        return html;
    }

    function at(x, y, scale, inner, extra) {
        return '<g transform="translate(' + x + ' ' + y + ')' + (scale && scale !== 1 ? ' scale(' + scale + ')' : '') + '"' +
            (extra || '') + '>' + inner + '</g>';
    }

    function stars(count, seed, area, fill) {
        var random = seeded(seed);
        return repeat(count, function () {
            var x = Math.round(area[0] + random() * area[2]);
            var y = Math.round(area[1] + random() * area[3]);
            var scale = (0.25 + random() * 0.5).toFixed(2);
            var delay = (-random() * 2.4).toFixed(2);
            return '<g class="k66x-twinkle" style="--d:' + delay + 's">' +
                '<use href="#k66x-star" transform="translate(' + x + ' ' + y + ') scale(' + scale + ')" fill="' + (fill || '#fff') + '"/></g>';
        });
    }

    function windowSnow(count, seed, area) {
        var random = seeded(seed);
        return repeat(count, function () {
            var x = Math.round(area[0] + random() * area[2]);
            var y = Math.round(area[1] - random() * 40);
            return '<circle class="k66x-fall" cx="' + x + '" cy="' + y + '" r="' + (2 + random() * 3).toFixed(1) +
                '" fill="#fff" style="--d:' + (-random() * 3).toFixed(2) + 's;--t:' + (2.4 + random() * 2).toFixed(2) + 's"/>';
        });
    }

    /* ---------------------------------------------------------------------
       Símbolos compartidos
       --------------------------------------------------------------------- */
    function sprite() {
        return '' +
        '<svg class="k66x-sprite" width="0" height="0" aria-hidden="true" focusable="false"><defs>' +
            '<linearGradient id="k66x-grad-tree" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#47d880"/><stop offset="1" stop-color="#0f7a3c"/></linearGradient>' +
            '<radialGradient id="k66x-grad-glass" cx=".3" cy=".25" r=".95"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".5" stop-color="#e3f6ff" stop-opacity=".32"/><stop offset="1" stop-color="#bfe6ff" stop-opacity=".2"/></radialGradient>' +
            '<linearGradient id="k66x-grad-cup" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".35" stop-color="#fff" stop-opacity=".14"/><stop offset=".8" stop-color="#d9f1ff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity=".65"/></linearGradient>' +
            '<path id="k66x-star" d="M0-22 5.3-7.3 20.9-6.8 8.6 2.8 12.9 17.8 0 9-12.9 17.8-8.6 2.8-20.9-6.8-5.3-7.3Z"/>' +

            // Árbol navideño (origen: base del tronco)
            '<g id="k66x-tree">' +
                '<rect x="-16" y="-34" width="32" height="34" rx="5" fill="#7b4a26"/>' +
                '<path d="M0-250 L72-160 H38 L104-82 H62 L130-26 H-130 L-62-82 H-104 L-38-160 H-72Z" fill="url(#k66x-grad-tree)"/>' +
                '<path d="M-52-150 Q0-128 46-166 M-86-74 Q0-46 84-96 M-116-30 Q-20-6 110-44" fill="none" stroke="#ffd54f" stroke-width="5" stroke-linecap="round" opacity=".9"/>' +
                '<g class="k66x-orbs">' +
                    '<circle cx="-20" cy="-190" r="9" fill="#ff4d6d"/><circle cx="24" cy="-130" r="10" fill="#4cc9f0"/>' +
                    '<circle cx="-44" cy="-112" r="10" fill="#ffd23f"/><circle cx="52" cy="-62" r="11" fill="#ff4d6d"/>' +
                    '<circle cx="-14" cy="-70" r="10" fill="#b388ff"/><circle cx="-80" cy="-42" r="11" fill="#4cc9f0"/>' +
                    '<circle cx="90" cy="-30" r="10" fill="#ffd23f"/><circle cx="10" cy="-36" r="9" fill="#ff8c42"/>' +
                '</g>' +
            '</g>' +

            // Hombre de jengibre (origen: centro; pies en y=+66)
            '<g id="k66x-ginger">' +
                '<g fill="#c0763a">' +
                    '<circle cx="0" cy="-58" r="28"/>' +
                    '<rect x="-60" y="-32" width="120" height="24" rx="12"/>' +
                    '<rect x="-26" y="-38" width="52" height="62" rx="20"/>' +
                    '<rect x="-30" y="10" width="24" height="56" rx="12" transform="rotate(14 -18 10)"/>' +
                    '<rect x="6" y="10" width="24" height="56" rx="12" transform="rotate(-14 18 10)"/>' +
                '</g>' +
                '<g fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">' +
                    '<path d="M-54-27 l4 7 4-7 4 7"/><path d="M38-27 l4 7 4-7 4 7"/>' +
                    '<path d="M-43 55 l5-5 5 5 5-5"/><path d="M23 55 l5-5 5 5 5-5"/>' +
                    '<path d="M-11-47 Q0-38 11-47"/>' +
                '</g>' +
                '<circle cx="-10" cy="-63" r="4.5" fill="#3b1d0c"/><circle cx="10" cy="-63" r="4.5" fill="#3b1d0c"/>' +
                '<circle cx="-8.5" cy="-64.5" r="1.4" fill="#fff"/><circle cx="11.5" cy="-64.5" r="1.4" fill="#fff"/>' +
                '<circle cx="-19" cy="-50" r="5" fill="#ff8fa3" opacity=".75"/><circle cx="19" cy="-50" r="5" fill="#ff8fa3" opacity=".75"/>' +
                '<circle cx="0" cy="-16" r="5.5" fill="#ff3b5c"/><circle cx="0" cy="0" r="5.5" fill="#3ddc97"/><circle cx="0" cy="14" r="5.5" fill="#ffd23f"/>' +
            '</g>' +

            // Regalo (origen: base al centro; colores por variables CSS)
            '<g id="k66x-gift">' +
                '<rect x="-45" y="-70" width="90" height="70" rx="6" style="fill:var(--gift,#e5263f)"/>' +
                '<rect x="-8" y="-70" width="16" height="70" style="fill:var(--ribbon,#ffd23f)"/>' +
                '<g class="k66x-gift-lid">' +
                    '<rect x="-50" y="-86" width="100" height="20" rx="5" style="fill:var(--gift-lid,#b3122a)"/>' +
                    '<rect x="-8" y="-86" width="16" height="20" style="fill:var(--ribbon,#ffd23f)"/>' +
                    '<path d="M0-86 C-30-114-46-88-8-86 M0-86 C30-114 46-88 8-86" fill="none" stroke-width="7" stroke-linecap="round" style="stroke:var(--ribbon,#ffd23f)"/>' +
                '</g>' +
            '</g>' +

            // Bastón de caramelo
            '<g id="k66x-cane">' +
                '<path d="M0 0 V-90 a22 22 0 0 1 44 0 v6" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/>' +
                '<path d="M0 0 V-90 a22 22 0 0 1 44 0 v6" fill="none" stroke="#e5263f" stroke-width="13" stroke-dasharray="10 10"/>' +
            '</g>' +

            // Vaso transparente con pajilla (Graco Pack)
            '<g id="k66x-cup">' +
                '<path d="M18-60 L40-214" stroke="#fff" stroke-width="10" stroke-linecap="round"/>' +
                '<path d="M18-60 L40-214" stroke="#ff3b5c" stroke-width="10" stroke-dasharray="9 9"/>' +
                '<path d="M-44-96 H44 L38 0 H-38Z" style="fill:var(--drink,#ff6b8b)" opacity=".55"/>' +
                '<path d="M-48-150 H48 L38 0 H-38Z" fill="url(#k66x-grad-cup)" stroke="#fff" stroke-opacity=".9" stroke-width="3" stroke-linejoin="round"/>' +
                '<path d="M-49-150 H49" stroke="#fff" stroke-width="6" stroke-linecap="round"/>' +
                '<path d="M-31-132 L-25-22" stroke="#fff" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>' +
            '</g>' +

            // Cuchara transparente
            '<g id="k66x-spoon">' +
                '<rect x="-5" y="-98" width="10" height="98" rx="5" fill="#fff" opacity=".9"/>' +
                '<ellipse cx="0" cy="-120" rx="18" ry="25" fill="url(#k66x-grad-glass)" stroke="#fff" stroke-width="3"/>' +
            '</g>' +

            // Escoba duende (Escocesa; origen: base de las cerdas)
            '<g id="k66x-broom">' +
                '<rect x="-7" y="-330" width="14" height="214" rx="7" fill="#a86b3c"/>' +
                '<path d="M-6-172 Q-38-160-52-132" stroke="#a86b3c" stroke-width="7" fill="none" stroke-linecap="round"/>' +
                '<path d="M6-172 Q38-160 52-132" stroke="#a86b3c" stroke-width="7" fill="none" stroke-linecap="round"/>' +
                '<circle cx="-52" cy="-128" r="10" fill="#e5263f"/><circle cx="52" cy="-128" r="10" fill="#e5263f"/>' +
                '<path d="M-28-318 Q-6-384 44-374 Q16-354 20-318Z" fill="#22b968"/>' +
                '<rect x="-32" y="-324" width="56" height="13" rx="6.5" fill="#fff"/>' +
                '<circle cx="46" cy="-374" r="10" fill="#fff"/>' +
                '<path d="M-36-108 H36 L66 0 H-66Z" fill="#f4c24d"/>' +
                '<path d="M-24-100 L-46-4 M-10-100 L-18-2 M4-100 L6-2 M18-100 L30-2 M30-102 L54-6" stroke="#d99a1e" stroke-width="3"/>' +
                '<rect x="-36" y="-128" width="72" height="22" rx="6" fill="#e5263f"/>' +
                '<rect x="-36" y="-121" width="72" height="6" fill="#ffd23f"/>' +
                '<circle cx="-14" cy="-74" r="7" fill="#3b2108"/><circle cx="14" cy="-74" r="7" fill="#3b2108"/>' +
                '<circle cx="-12" cy="-76" r="2.2" fill="#fff"/><circle cx="16" cy="-76" r="2.2" fill="#fff"/>' +
                '<circle cx="-26" cy="-58" r="6" fill="#ff8fa3" opacity=".8"/><circle cx="26" cy="-58" r="6" fill="#ff8fa3" opacity=".8"/>' +
                '<path d="M-14-54 Q0-40 14-54" stroke="#7a3e00" stroke-width="4" fill="none" stroke-linecap="round"/>' +
            '</g>' +

            // Bolígrafo Bolik (origen: punta)
            '<g id="k66x-pen">' +
                '<g class="k66x-march-arm"><path d="M-22-120 L-46-96" stroke-width="8" stroke-linecap="round" style="stroke:var(--pen,#1e5bd8)"/><circle cx="-48" cy="-94" r="8" fill="#fff"/></g>' +
                '<rect x="-22" y="-212" width="44" height="172" rx="16" style="fill:var(--pen,#1e5bd8)"/>' +
                '<rect x="-22" y="-82" width="44" height="40" rx="6" fill="#263238" opacity=".85"/>' +
                '<path d="M-20-44 H20 L4 0 H-4Z" fill="#cfd8dc"/><circle cx="0" cy="-2" r="3" fill="#263238"/>' +
                '<rect x="13" y="-206" width="8" height="70" rx="4" fill="#eceff1"/>' +
                '<circle cx="-9" cy="-160" r="7" fill="#fff"/><circle cx="9" cy="-160" r="7" fill="#fff"/>' +
                '<circle cx="-8" cy="-159" r="3.4" fill="#1b1b1b"/><circle cx="10" cy="-159" r="3.4" fill="#1b1b1b"/>' +
                '<path d="M-10-142 Q0-132 10-142" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
                '<path d="M-26-208 Q-6-266 36-252 Q12-238 20-208Z" fill="#e5263f"/>' +
                '<rect x="-28" y="-216" width="56" height="14" rx="7" fill="#fff"/><circle cx="38" cy="-252" r="8" fill="#fff"/>' +
            '</g>' +

            // Lápiz Bolik (origen: punta)
            '<g id="k66x-pencil">' +
                '<g class="k66x-march-arm"><path d="M-22-118 L-46-94" stroke="#ffb300" stroke-width="8" stroke-linecap="round"/><circle cx="-48" cy="-92" r="8" fill="#fff"/></g>' +
                '<rect x="-22" y="-202" width="44" height="152" fill="#ffca28"/>' +
                '<rect x="-7" y="-202" width="14" height="152" fill="#ffb300"/>' +
                '<rect x="-23" y="-228" width="46" height="26" rx="3" fill="#b0bec5"/>' +
                '<path d="M-23-220 H23 M-23-210 H23" stroke="#90a4ae" stroke-width="3"/>' +
                '<rect x="-22" y="-252" width="44" height="28" rx="10" fill="#ff8fab"/>' +
                '<path d="M-22-50 H22 L0 0Z" fill="#f5d6a8"/><path d="M-7-16 H7 L0 0Z" fill="#37474f"/>' +
                '<circle cx="-9" cy="-152" r="7" fill="#fff"/><circle cx="9" cy="-152" r="7" fill="#fff"/>' +
                '<circle cx="-8" cy="-151" r="3.4" fill="#1b1b1b"/><circle cx="10" cy="-151" r="3.4" fill="#1b1b1b"/>' +
                '<path d="M-10-134 Q0-124 10-134" stroke="#8a5a00" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
                '<path d="M-24-248 Q-4-300 36-288 Q12-274 20-248Z" fill="#22b968"/>' +
                '<rect x="-26" y="-256" width="52" height="13" rx="6.5" fill="#fff"/><circle cx="38" cy="-288" r="8" fill="#fff"/>' +
            '</g>' +
        '</defs></svg>';
    }

    /* ---------------------------------------------------------------------
       Apertura
       --------------------------------------------------------------------- */
    var intro = {
        id: 'intro',
        caption: 'Grupo K66',
        logo: 'k66',
        markup: function (ctx) {
            var title = '¡Felices Fiestas!'.split('').map(function (letter) {
                return '<span>' + letter + '</span>';
            }).join('');
            return '' +
            '<svg class="k66x-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
                '<defs>' +
                    '<radialGradient id="k66x-i-bg" cx=".5" cy=".4" r=".75"><stop offset="0" stop-color="#2156b0"/><stop offset=".6" stop-color="#102a63"/><stop offset="1" stop-color="#071431"/></radialGradient>' +
                    '<radialGradient id="k66x-i-orb" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ff98a8"/><stop offset=".45" stop-color="#e0213f"/><stop offset="1" stop-color="#6e0718"/></radialGradient>' +
                    '<radialGradient id="k66x-i-halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd23f" stop-opacity=".55"/><stop offset="1" stop-color="#ffd23f" stop-opacity="0"/></radialGradient>' +
                '</defs>' +
                '<rect width="1600" height="900" fill="url(#k66x-i-bg)"/>' +
                stars(46, 7, [40, 30, 1520, 820], '#fff') +
                stars(10, 21, [60, 40, 1480, 400], '#ffd23f') +
                '<circle class="k66x-i-halo" cx="800" cy="400" r="330" fill="url(#k66x-i-halo)"/>' +
                '<path d="M800 0 V218" stroke="#ffd23f" stroke-width="4"/>' +
                '<g class="k66x-i-orn">' +
                    '<circle cx="800" cy="214" r="13" fill="none" stroke="#ffd23f" stroke-width="5"/>' +
                    '<rect x="768" y="222" width="64" height="38" rx="8" fill="#e2b23a"/>' +
                    '<path d="M772 234 H828 M772 246 H828" stroke="#b8861b" stroke-width="3"/>' +
                    '<circle cx="800" cy="410" r="160" fill="url(#k66x-i-orb)"/>' +
                    '<path d="M660 360 Q800 330 940 360 M652 470 Q800 500 948 470" stroke="#ffd23f" stroke-width="7" fill="none" opacity=".75"/>' +
                    '<image class="k66x-i-logo" href="' + ctx.logos.k66 + '" x="665" y="327" width="270" height="167" preserveAspectRatio="xMidYMid meet"/>' +
                    '<ellipse cx="736" cy="330" rx="46" ry="24" fill="#fff" opacity=".35" transform="rotate(-30 736 330)"/>' +
                '</g>' +
            '</svg>' +
            '<div class="k66x-intro-text">' +
                '<p class="k66x-intro-kicker">Grupo K66 les desea</p>' +
                '<h2 class="k66x-intro-title">' + title + '</h2>' +
            '</div>';
        },
        animate: function (root, gsap) {
            var q = function (selector) { return root.querySelectorAll(selector); };
            var tl = gsap.timeline();
            tl.from(q('.k66x-i-orn'), { scale: 0.2, rotation: -25, opacity: 0, transformOrigin: '50% 0%', duration: 0.9, ease: 'elastic.out(1, 0.5)' }, 0.25)
              .from(q('.k66x-i-halo'), { scale: 0, transformOrigin: '50% 50%', opacity: 0, duration: 1 }, 0.4)
              .from(q('.k66x-intro-kicker'), { y: 20, opacity: 0, duration: 0.5 }, 0.7)
              .from(q('.k66x-intro-title span'), { y: 60, rotation: -20, opacity: 0, scale: 0.4, duration: 0.6, stagger: 0.045, ease: 'back.out(2.5)' }, 0.85)
              .to(q('.k66x-i-orn'), { rotation: 4, transformOrigin: '50% 0%', yoyo: true, repeat: 3, duration: 0.35, ease: 'sine.inOut' }, 1.2)
              .set({}, {}, 2.5);
            return tl;
        }
    };

    /* ---------------------------------------------------------------------
       Graco Pack · Taller de jengibre
       --------------------------------------------------------------------- */
    function gracoBox(x, candies) {
        return at(x, 600, 1, '<g class="k66x-g-box">' +
            candies +
            '<path d="M-75 0 L-82-62 H82 L75 0Z" fill="url(#k66x-grad-glass)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>' +
            '<path d="M-60-10 L-64-52" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/>' +
            '<rect x="-34" y="-42" width="68" height="22" rx="11" fill="#22b968"/>' +
            '<text x="0" y="-26" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="800" fill="#fff">GRACO</text>' +
            '<g class="k66x-g-lid"><path d="M-84-62 L-78-98 H78 L84-62Z" fill="url(#k66x-grad-glass)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></g>' +
        '</g>');
    }

    function peppermint(x, y) {
        return '<g class="k66x-g-candy" transform="translate(' + x + ' ' + y + ')"><circle r="16" fill="#fff"/>' +
            '<path d="M0-16 A16 16 0 0 1 16 0 L0 0Z M0 16 A16 16 0 0 1-16 0 L0 0Z" fill="#e5263f"/><circle r="4" fill="#fff"/></g>';
    }

    function cookie(x, y) {
        return '<g class="k66x-g-candy" transform="translate(' + x + ' ' + y + ')"><circle r="17" fill="#d99a5b"/>' +
            '<circle cx="-5" cy="-4" r="3" fill="#5d3415"/><circle cx="6" cy="3" r="3" fill="#5d3415"/><circle cx="-2" cy="8" r="2.5" fill="#5d3415"/></g>';
    }

    function gumdrop(x, y, color) {
        return '<path d="M' + (x - 13) + ' ' + y + ' a13 13 0 0 1 26 0Z" fill="' + color + '"/>';
    }

    var graco = {
        id: 'graco',
        caption: 'Graco Pack · Taller de jengibre',
        logo: 'graco',
        markup: function (ctx) {
            return '' +
            '<svg class="k66x-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
                '<defs>' +
                    '<linearGradient id="k66x-g-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd6a5"/><stop offset=".55" stop-color="#ff9e7d"/><stop offset="1" stop-color="#f2668b"/></linearGradient>' +
                    '<radialGradient id="k66x-g-sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient>' +
                    '<linearGradient id="k66x-g-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cf8445"/><stop offset="1" stop-color="#a65a24"/></linearGradient>' +
                    '<pattern id="k66x-g-stripes" width="44" height="90" patternUnits="userSpaceOnUse"><rect width="22" height="90" fill="#e5263f"/><rect x="22" width="22" height="90" fill="#fff"/></pattern>' +
                '</defs>' +
                '<rect width="1600" height="900" fill="url(#k66x-g-sky)"/>' +
                '<circle cx="1260" cy="210" r="280" fill="url(#k66x-g-sun)"/>' +
                stars(16, 3, [40, 30, 1520, 320], '#fff') +
                '<path d="M0 560 C220 470 380 540 600 500 C820 460 980 540 1220 490 C1400 455 1520 500 1600 480 V900 H0Z" fill="#ffc2d4" opacity=".85"/>' +
                '<path d="M0 700 C200 668 420 712 640 690 C860 668 1080 712 1300 690 C1460 676 1540 690 1600 684 V900 H0Z" fill="#fffaf2"/>' +

                // Árboles de galleta
                at(640, 700, 0.75, '<g class="k66x-g-tree"><use href="#k66x-tree"/></g>') +
                at(1520, 708, 0.95, '<g class="k66x-g-tree"><use href="#k66x-tree"/></g>') +
                at(70, 712, 0.7, '<g class="k66x-g-tree"><use href="#k66x-tree"/></g>') +

                // Casita de jengibre
                at(130, 0, 1, '<g class="k66x-g-house">' +
                    '<rect x="270" y="330" width="44" height="90" fill="#8d4a1d"/><rect x="264" y="322" width="56" height="14" rx="7" fill="#fff"/>' +
                    '<rect x="30" y="470" width="320" height="230" rx="8" fill="url(#k66x-g-wall)"/>' +
                    '<rect x="30" y="470" width="320" height="230" rx="8" fill="none" stroke="#fff" stroke-width="7" stroke-dasharray="0 20" stroke-linecap="round"/>' +
                    '<path d="M0 486 L190 300 L380 486Z" fill="#8d4a1d"/>' +
                    '<path d="M0 486 L190 300 L380 486" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>' +
                    gumdrop(47, 445, '#ff3b5c') + gumdrop(95, 399, '#3ddc97') + gumdrop(142, 352, '#4cc9f0') +
                    gumdrop(333, 445, '#ffd23f') + gumdrop(285, 399, '#b388ff') + gumdrop(238, 352, '#ff8c42') +
                    '<rect class="k66x-glow" x="62" y="540" width="70" height="70" rx="8" fill="#ffe082"/>' +
                    '<rect class="k66x-glow" x="248" y="540" width="70" height="70" rx="8" fill="#ffe082"/>' +
                    '<path d="M97 540 V610 M62 575 H132 M283 540 V610 M248 575 H318" stroke="#fff" stroke-width="6"/>' +
                    '<path d="M150 700 V600 a40 40 0 0 1 80 0 V700Z" fill="#6d3815" stroke="#fff" stroke-width="6"/>' +
                    '<circle cx="214" cy="652" r="6" fill="#ffd23f"/>' +
                    at(126, 700, 0.75, '<use href="#k66x-cane"/>') +
                    '<g transform="translate(254 700) scale(-0.75 0.75)"><use href="#k66x-cane"/></g>' +
                '</g>') +

                // Mostrador con productos
                '<g class="k66x-g-counter">' +
                    '<rect x="770" y="618" width="700" height="88" fill="url(#k66x-g-stripes)"/>' +
                    '<path d="M770 706 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0 q17.5 16 35 0" fill="#fff"/>' +
                    '<rect x="756" y="598" width="728" height="26" rx="10" fill="#fff"/>' +
                '</g>' +
                at(830, 600, 0.82, '<g class="k66x-g-cup"><use href="#k66x-cup"/></g>') +
                at(920, 600, 0.82, '<g class="k66x-g-cup"><use href="#k66x-cup" style="--drink:#7ad3ff"/></g>') +
                at(1010, 600, 0.82, '<g class="k66x-g-cup"><use href="#k66x-cup" style="--drink:#b6f0a0"/></g>') +
                '<g transform="translate(1080 600) rotate(-14) scale(.8)"><g class="k66x-g-spoon"><use href="#k66x-spoon"/></g></g>' +
                '<g transform="translate(1098 600) scale(.8)"><g class="k66x-g-spoon"><use href="#k66x-spoon"/></g></g>' +
                '<g transform="translate(1116 600) rotate(14) scale(.8)"><g class="k66x-g-spoon"><use href="#k66x-spoon"/></g></g>' +
                gracoBox(1230, peppermint(-42, -24) + cookie(-6, -30) + peppermint(30, -22) + cookie(48, -44) + peppermint(-20, -50)) +
                gracoBox(1390, cookie(-44, -24) + peppermint(-8, -26) + cookie(30, -24) + peppermint(10, -50) + cookie(-30, -50)) +

                // Galleta con el logo de Graco
                '<path d="M712 0 V140 M888 0 V140" stroke="#e5263f" stroke-width="7"/>' +
                at(800, 255, 1, '<g class="k66x-g-sign">' +
                    '<circle r="150" fill="#c97a3d"/>' +
                    '<circle r="136" fill="none" stroke="#fff" stroke-width="9" stroke-dasharray="0 22" stroke-linecap="round"/>' +
                    '<circle r="116" fill="#fffaf2"/>' +
                    '<image href="' + ctx.logos.graco + '" x="-98" y="-78" width="196" height="156" preserveAspectRatio="xMidYMid meet"/>' +
                '</g>') +

                // Hombres de jengibre bailando
                at(330, 792, 1.05, '<g class="k66x-g-ginger"><g class="k66x-g-ginger-body"><use href="#k66x-ginger"/></g></g>') +
                at(700, 800, 0.95, '<g class="k66x-g-ginger"><g class="k66x-g-ginger-body"><use href="#k66x-ginger"/></g></g>') +
                at(1080, 796, 1.1, '<g class="k66x-g-ginger"><g class="k66x-g-ginger-body"><use href="#k66x-ginger"/></g></g>') +
                at(1440, 802, 0.9, '<g class="k66x-g-ginger"><g class="k66x-g-ginger-body"><use href="#k66x-ginger"/></g></g>') +
            '</svg>';
        },
        animate: function (root, gsap) {
            var q = function (selector) { return root.querySelectorAll(selector); };
            var tl = gsap.timeline();
            tl.from(q('.k66x-g-tree'), { scale: 0, transformOrigin: '50% 100%', duration: 0.6, stagger: 0.12, ease: 'back.out(2)' }, 0)
              .from(q('.k66x-g-house'), { y: 300, opacity: 0, duration: 0.7, ease: 'back.out(1.4)' }, 0)
              .from(q('.k66x-g-counter'), { y: 260, opacity: 0, duration: 0.6, ease: 'power3.out' }, 0.15)
              .from(q('.k66x-g-ginger'), { y: 340, duration: 0.6, stagger: 0.12, ease: 'back.out(2)' }, 0.25)
              .to(q('.k66x-g-ginger-body'), { rotation: 14, transformOrigin: '50% 100%', yoyo: true, repeat: 9, duration: 0.24, ease: 'sine.inOut', stagger: 0.08 }, 0.9)
              .to(q('.k66x-g-ginger'), { y: -46, yoyo: true, repeat: 7, duration: 0.24, ease: 'power1.out', stagger: 0.1 }, 1.4)
              .from(q('.k66x-g-cup'), { x: 520, opacity: 0, duration: 0.6, stagger: 0.12, ease: 'power3.out' }, 0.45)
              .from(q('.k66x-g-spoon'), { rotation: -90, opacity: 0, transformOrigin: '50% 100%', stagger: 0.08, duration: 0.5, ease: 'back.out(2)' }, 0.85)
              .from(q('.k66x-g-box'), { y: -760, duration: 0.85, stagger: 0.2, ease: 'bounce.out' }, 0.7)
              .fromTo(q('.k66x-g-lid'), { rotation: -110, transformOrigin: '0% 100%' }, { rotation: 0, transformOrigin: '0% 100%', duration: 0.5, stagger: 0.15, ease: 'back.out(2)', immediateRender: true }, 2.6)
              .from(q('.k66x-g-candy'), { y: '-=440', opacity: 0, rotation: -180, duration: 0.55, stagger: 0.06, ease: 'bounce.out' }, 1.6)
              .from(q('.k66x-g-sign'), { scale: 0, rotation: -40, transformOrigin: '50% 50%', duration: 1, ease: 'elastic.out(1, 0.45)' }, 1.1)
              .to(q('.k66x-g-sign'), { rotation: 6, transformOrigin: '50% 0%', yoyo: true, repeat: 3, duration: 0.45, ease: 'sine.inOut' }, 2.2)
              .set({}, {}, 4.5);
            return tl;
        }
    };

    /* ---------------------------------------------------------------------
       Escocesa · Los duendes de Santa
       --------------------------------------------------------------------- */
    function stocking(x, color, delay) {
        return at(x, 364, 1, '<g class="k66x-swing" style="--d:' + delay + 's">' +
            '<path d="M-15 0 H15 V52 Q15 70 0 74 L-26 80 Q-42 83-42 68 Q-42 58-28 54 L-15 50Z" fill="' + color + '"/>' +
            '<rect x="-18" y="-4" width="36" height="17" rx="4" fill="#fff"/></g>');
    }

    function person(x, y, scale, sweater, hair, skin, delay) {
        return at(x, y, scale, '<g class="k66x-e-person">' +
            '<rect x="-32" y="-72" width="64" height="78" rx="26" fill="' + sweater + '"/>' +
            '<path d="M-28-42 l8 8 8-8 8 8 8-8 8 8 8-8" stroke="#fff" stroke-width="4" fill="none" stroke-linejoin="round"/>' +
            '<g class="k66x-bob" style="--d:' + delay + 's">' +
                '<circle cy="-100" r="27" fill="' + skin + '"/>' +
                '<path d="M-27-104 Q-22-132 0-129 Q24-132 27-102 Q8-116-27-104Z" fill="' + hair + '"/>' +
                '<circle cx="-9" cy="-100" r="3.4" fill="#2b1a10"/><circle cx="9" cy="-100" r="3.4" fill="#2b1a10"/>' +
                '<path d="M-10-88 Q0-79 10-88" stroke="#7a3e00" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
                '<circle cx="-17" cy="-90" r="4.5" fill="#ff8fa3" opacity=".7"/><circle cx="17" cy="-90" r="4.5" fill="#ff8fa3" opacity=".7"/>' +
                '<path d="M-28-118 Q-8-162 30-150 Q12-138 22-118Z" fill="#e5263f"/>' +
                '<rect x="-31" y="-124" width="58" height="12" rx="6" fill="#fff"/><circle cx="32" cy="-150" r="7" fill="#fff"/>' +
            '</g>' +
        '</g>');
    }

    var escocesa = {
        id: 'escocesa',
        caption: 'Escocesa · Los duendes de Santa',
        logo: 'escocesa',
        markup: function (ctx) {
            return '' +
            '<svg class="k66x-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
                '<defs>' +
                    '<linearGradient id="k66x-e-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a3243a"/><stop offset="1" stop-color="#6e1224"/></linearGradient>' +
                    '<pattern id="k66x-e-paper" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M40 12 L52 40 L40 68 L28 40Z" fill="#ffd23f" opacity=".13"/><circle cx="0" cy="0" r="5" fill="#ffd23f" opacity=".16"/><circle cx="80" cy="80" r="5" fill="#ffd23f" opacity=".16"/></pattern>' +
                    '<linearGradient id="k66x-e-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b77744"/><stop offset="1" stop-color="#83491f"/></linearGradient>' +
                    '<linearGradient id="k66x-e-night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d2350"/><stop offset="1" stop-color="#2a5aa0"/></linearGradient>' +
                    '<pattern id="k66x-e-brick" width="60" height="30" patternUnits="userSpaceOnUse"><rect width="60" height="30" fill="#b54a34"/><path d="M0 0.5 H60 M0 15 H60 M30 0 V15 M0 15 V30 M60 15 V30" stroke="#8c3524" stroke-width="3"/></pattern>' +
                    '<radialGradient id="k66x-e-fireglow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffb74d" stop-opacity=".85"/><stop offset="1" stop-color="#ffb74d" stop-opacity="0"/></radialGradient>' +
                    '<clipPath id="k66x-e-winclip"><rect x="130" y="170" width="270" height="280" rx="6"/></clipPath>' +
                '</defs>' +
                '<rect width="1600" height="660" fill="url(#k66x-e-wall)"/>' +
                '<rect width="1600" height="660" fill="url(#k66x-e-paper)"/>' +
                '<rect y="560" width="1600" height="100" fill="#5a0f1d"/><rect y="556" width="1600" height="8" fill="#ffd23f" opacity=".55"/>' +
                '<rect y="660" width="1600" height="240" fill="url(#k66x-e-floor)"/>' +
                '<path d="M0 724 H1600 M0 792 H1600 M0 860 H1600 M200 660 V724 M620 724 V792 M980 660 V724 M1340 792 V860 M420 792 V860" stroke="#6d3f1c" stroke-width="3" opacity=".45"/>' +
                '<ellipse cx="820" cy="800" rx="520" ry="70" fill="#1f8a4c"/>' +
                '<ellipse cx="820" cy="800" rx="480" ry="54" fill="none" stroke="#ffd23f" stroke-width="5" stroke-dasharray="14 10"/>' +

                // Guirnalda de la pared
                '<path d="M0 34 Q200 104 400 34 T800 34 T1200 34 T1600 34" stroke="#1f8a4c" stroke-width="20" fill="none" stroke-linecap="round"/>' +
                repeat(4, function (i) { return '<g transform="translate(' + (i * 400) + ' 34)"><path d="M-16-12 L0 0 L-16 12Z M16-12 L0 0 L16 12Z" fill="#e5263f"/><circle r="6" fill="#ffd23f"/></g>'; }) +

                // Ventana nevada
                '<g class="k66x-e-window">' +
                    '<rect x="112" y="152" width="306" height="316" rx="14" fill="#f5efe6"/>' +
                    '<rect x="130" y="170" width="270" height="280" rx="6" fill="url(#k66x-e-night)"/>' +
                    '<g clip-path="url(#k66x-e-winclip)">' +
                        '<circle cx="340" cy="228" r="30" fill="#fff6d5"/>' +
                        '<path d="M130 420 Q220 392 300 414 T400 404 V450 H130Z" fill="#fff"/>' +
                        at(190, 420, 0.25, '<use href="#k66x-tree"/>') + at(240, 416, 0.18, '<use href="#k66x-tree"/>') +
                        windowSnow(18, 11, [130, 170, 270, 0]) +
                    '</g>' +
                    '<path d="M265 170 V450 M130 310 H400" stroke="#f5efe6" stroke-width="12"/>' +
                    '<path d="M96 140 Q146 300 108 486 H84 V140Z M434 140 Q384 300 422 486 H446 V140Z" fill="#c62828"/>' +
                '</g>' +

                // Cuadro con el logo de Escocesa
                at(800, 150, 1, '<g class="k66x-e-frame">' +
                    '<rect x="-176" y="-74" width="352" height="148" rx="12" fill="#d4a017"/>' +
                    '<rect x="-162" y="-60" width="324" height="120" rx="6" fill="#fff"/>' +
                    '<image href="' + ctx.logos.escocesa + '" x="-146" y="-50" width="292" height="100" preserveAspectRatio="xMidYMid meet"/>' +
                    '<circle cx="-150" cy="-74" r="10" fill="#e5263f"/><circle cx="-134" cy="-80" r="10" fill="#e5263f"/>' +
                    '<path d="M-172-70 q20-22 34-4 M-118-82 q-4 26-22 14" fill="#1f8a4c" stroke="#1f8a4c" stroke-width="6"/>' +
                '</g>') +

                // Chimenea
                '<g class="k66x-e-fireplace">' +
                    '<rect x="1100" y="360" width="380" height="300" fill="url(#k66x-e-brick)"/>' +
                    '<path d="M1180 660 V500 a110 70 0 0 1 220 0 V660Z" fill="#1b0d08"/>' +
                    '<ellipse class="k66x-glow" cx="1290" cy="610" rx="150" ry="90" fill="url(#k66x-e-fireglow)"/>' +
                    '<path class="k66x-flame" d="M1236 636 C1216 596 1246 566 1242 520 C1282 552 1298 596 1284 636Z" fill="#ff7a1a"/>' +
                    '<path class="k66x-flame" d="M1276 636 C1258 580 1300 548 1296 492 C1344 540 1350 596 1328 636Z" fill="#ff9800"/>' +
                    '<path class="k66x-flame" d="M1268 636 C1262 604 1290 584 1292 556 C1318 590 1316 616 1306 636Z" fill="#ffe082"/>' +
                    '<rect x="1214" y="628" width="152" height="22" rx="11" fill="#6d4321"/>' +
                    '<rect x="1230" y="640" width="120" height="18" rx="9" fill="#5a3518" transform="rotate(-6 1290 649)"/>' +
                    '<rect x="1080" y="330" width="420" height="34" rx="6" fill="#5d3a1e"/>' +
                    stocking(1150, '#e5263f', -0.2) + stocking(1290, '#1f8a4c', -0.9) + stocking(1430, '#e5263f', -0.5) +
                    '<rect x="1120" y="296" width="14" height="36" rx="3" fill="#fff"/><path d="M1127 280 q8 8 0 16 q-8-8 0-16Z" class="k66x-flame" fill="#ffb300"/>' +
                    '<rect x="1446" y="296" width="14" height="36" rx="3" fill="#fff"/><path d="M1453 280 q8 8 0 16 q-8-8 0-16Z" class="k66x-flame" fill="#ffb300"/>' +
                '</g>' +

                // Árbol, estrella y regalos
                at(560, 705, 1.45, '<g class="k66x-e-tree"><use href="#k66x-tree"/></g>') +
                at(560, 337, 1, '<g class="k66x-e-star"><circle r="38" fill="#ffd23f" opacity=".35"/><use href="#k66x-star" transform="scale(1.6)" fill="#ffd23f" stroke="#fff3b0" stroke-width="2"/></g>') +
                at(450, 722, 0.7, '<g class="k66x-e-gift"><use href="#k66x-gift" style="--gift:#1e88e5;--gift-lid:#1565c0;--ribbon:#fff"/></g>') +
                at(560, 728, 0.82, '<g class="k66x-e-gift"><use href="#k66x-gift"/></g>') +
                at(672, 720, 0.6, '<g class="k66x-e-gift"><use href="#k66x-gift" style="--gift:#22b968;--gift-lid:#178a4c;--ribbon:#ffd23f"/></g>') +

                // Sofá con la familia
                '<g class="k66x-e-sofa">' +
                    '<rect x="790" y="556" width="290" height="114" rx="30" fill="#2f6fb5"/>' +
                    '<rect x="770" y="612" width="52" height="92" rx="22" fill="#28609f"/><rect x="1048" y="612" width="52" height="92" rx="22" fill="#28609f"/>' +
                '</g>' +
                person(860, 650, 1, '#c62828', '#4e342e', '#f1c27d', -0.1) +
                person(940, 650, 1, '#1f8a4c', '#8d5524', '#e0ac69', -0.5) +
                person(1012, 650, 0.78, '#f4b400', '#2b1a10', '#c68642', -0.3) +
                '<rect x="800" y="640" width="270" height="52" rx="16" fill="#3d82cc"/>' +
                person(980, 830, 0.85, '#7e57c2', '#3e2723', '#ffdbac', -0.7) +
                at(1062, 852, 0.62, '<g class="k66x-e-bigift"><use href="#k66x-gift" style="--gift:#f72585;--gift-lid:#b5179e;--ribbon:#ffd23f"/></g>') +
                at(1062, 790, 1, '<g class="k66x-e-sparkles">' + stars(6, 5, [-70, -70, 140, 80], '#ffd23f') + '</g>') +

                // Nieve que se coló y las escobas duende
                at(230, 884, 1, '<g class="k66x-e-snowpile">' +
                    '<path d="M-130 0 Q-110-54-56-50 Q-24-86 20-60 Q74-76 116-32 Q136-10 130 0Z" fill="#fff"/>' +
                    '<path d="M-96-10 Q-60-36-20-24 Q30-44 90-16" stroke="#d7e9fb" stroke-width="8" fill="none" stroke-linecap="round"/>' +
                '</g>') +
                at(420, 888, 0.72, '<g class="k66x-e-broom k66x-e-broom-star"><g class="k66x-e-sweep"><use href="#k66x-broom"/></g></g>') +
                at(560, 888, 0.72, '<g class="k66x-e-broom"><g class="k66x-e-sweep"><use href="#k66x-broom"/></g></g>') +
                at(700, 888, 0.72, '<g class="k66x-e-broom"><g class="k66x-e-sweep"><use href="#k66x-broom"/></g></g>') +
            '</svg>';
        },
        animate: function (root, gsap) {
            var q = function (selector) { return root.querySelectorAll(selector); };
            var tl = gsap.timeline();
            tl.from(q('.k66x-e-tree'), { scale: 0, transformOrigin: '50% 100%', duration: 0.7, ease: 'back.out(1.6)' }, 0.05)
              .from(q('.k66x-e-frame'), { y: -260, rotation: -12, duration: 0.8, ease: 'bounce.out' }, 0.1)
              .from(q('.k66x-e-person'), { y: 90, opacity: 0, duration: 0.5, stagger: 0.1, ease: 'back.out(2)' }, 0.3)
              .from(q('.k66x-e-gift'), { y: -140, opacity: 0, duration: 0.6, stagger: 0.1, ease: 'bounce.out' }, 0.5)
              .from(q('.k66x-e-bigift'), { scale: 0, transformOrigin: '50% 100%', duration: 0.4, ease: 'back.out(2)' }, 0.7)
              .set(q('.k66x-e-star'), { scale: 0, opacity: 0, transformOrigin: '50% 50%' }, 0)
              .set(q('.k66x-e-sparkles'), { opacity: 0 }, 0)
              .from(q('.k66x-e-broom'), { x: 1800, duration: 0.9, stagger: 0.16, ease: 'power3.out' }, 0.55)
              .to(q('.k66x-e-sweep'), { rotation: -16, transformOrigin: '50% 100%', yoyo: true, repeat: 7, duration: 0.18, ease: 'sine.inOut', stagger: 0.06 }, 1.45)
              .to(q('.k66x-e-snowpile'), { scaleX: 0.1, scaleY: 0.05, opacity: 0, transformOrigin: '50% 100%', duration: 1.3, ease: 'power2.in' }, 1.6)
              .to(q('.k66x-e-broom-star'), { x: 246, y: -633, rotation: 360, duration: 0.6, ease: 'power2.out' }, 3.0)
              .to(q('.k66x-e-star'), { scale: 1, opacity: 1, rotation: 360, duration: 0.6, ease: 'back.out(3)' }, 3.5)
              .to(q('.k66x-e-broom-star'), { x: 0, y: 0, rotation: 720, duration: 0.7, ease: 'power2.inOut' }, 3.7)
              .to(q('.k66x-e-bigift'), { y: -20, duration: 0.2, yoyo: true, repeat: 1 }, 3)
              .to(q('.k66x-e-sparkles'), { opacity: 1, duration: 0.3 }, 3.2)
              .from(q('.k66x-e-sparkles g'), { scale: 0, transformOrigin: '50% 50%', duration: 0.5, stagger: 0.05, ease: 'back.out(3)' }, 3.2)
              .set({}, {}, 4.5);
            return tl;
        }
    };

    /* ---------------------------------------------------------------------
       Bolik · Fiesta en la oficina
       --------------------------------------------------------------------- */
    function marcher(x, symbol, color, scale) {
        return at(x, 884, scale, '<g class="k66x-b-marcher"><g class="k66x-b-hop"><use href="#' + symbol + '"' +
            (color ? ' style="--pen:' + color + '"' : '') + '/></g></g>');
    }

    function clip(x, y, rotation, color) {
        return '<g transform="translate(' + x + ' ' + y + ') rotate(' + rotation + ')"><g class="k66x-b-clip">' +
            '<path d="M0 0 V-34 a8 8 0 0 1 16 0 V-6 a5 5 0 0 1-10 0 V-28" stroke="' + color + '" stroke-width="4.5" fill="none" stroke-linecap="round"/></g></g>';
    }

    var bolik = {
        id: 'bolik',
        caption: 'Bolik · Fiesta en la oficina',
        logo: 'bolik',
        markup: function (ctx) {
            var random = seeded(17);
            var buildings = repeat(9, function (i) {
                var width = 34 + Math.round(random() * 20);
                var height = 90 + Math.round(random() * 150);
                var x = 1140 + i * 42;
                var lights = repeat(4, function (j) {
                    return '<rect class="k66x-twinkle" style="--d:' + (-random() * 2).toFixed(2) + 's" x="' + (x + 8 + (j % 2) * 14) + '" y="' +
                        (400 - height + 16 + Math.floor(j / 2) * 26) + '" width="8" height="10" fill="#ffe082"/>';
                });
                return '<rect x="' + x + '" y="' + (400 - height) + '" width="' + width + '" height="' + height + '" fill="#13234a"/>' + lights;
            });
            return '' +
            '<svg class="k66x-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
                '<defs>' +
                    '<linearGradient id="k66x-b-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf5ff"/><stop offset="1" stop-color="#c3ddf6"/></linearGradient>' +
                    '<linearGradient id="k66x-b-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5f6f92"/><stop offset="1" stop-color="#3f4b66"/></linearGradient>' +
                    '<linearGradient id="k66x-b-city" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1d44"/><stop offset="1" stop-color="#2c4c8a"/></linearGradient>' +
                    '<linearGradient id="k66x-b-screen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a6be8"/><stop offset="1" stop-color="#0d2f7a"/></linearGradient>' +
                    '<clipPath id="k66x-b-winclip"><rect x="1140" y="110" width="360" height="290" rx="6"/></clipPath>' +
                '</defs>' +
                '<rect width="1600" height="700" fill="url(#k66x-b-wall)"/>' +
                '<rect y="700" width="1600" height="200" fill="url(#k66x-b-floor)"/>' +
                '<rect y="692" width="1600" height="12" fill="#fff"/>' +

                // Ventana con ciudad nevada
                '<rect x="1124" y="94" width="392" height="322" rx="14" fill="#fff"/>' +
                '<rect x="1140" y="110" width="360" height="290" rx="6" fill="url(#k66x-b-city)"/>' +
                '<g clip-path="url(#k66x-b-winclip)">' + buildings + windowSnow(20, 13, [1140, 110, 360, 0]) + '</g>' +
                '<path d="M1320 110 V400" stroke="#fff" stroke-width="10"/>' +

                // Guirnalda con luces
                '<path d="M0 30 Q100 92 200 30 T400 30 T600 30 T800 30 T1000 30 T1200 30 T1400 30 T1600 30" stroke="#1f8a4c" stroke-width="20" fill="none"/>' +
                repeat(8, function (i) {
                    return '<g class="k66x-b-bulb" transform="translate(' + (100 + i * 200) + ' 64)"><rect x="-5" y="-6" width="10" height="9" rx="2" fill="#cdbb86"/>' +
                        '<ellipse class="k66x-twinkle" style="--d:' + (-i * 0.3).toFixed(1) + 's" cy="12" rx="9" ry="13" fill="' + COLORS[i % COLORS.length] + '"/></g>';
                }) +
                repeat(9, function (i) { return '<g transform="translate(' + (i * 200) + ' 30)"><path d="M-18-12 L0 0 L-18 12Z M18-12 L0 0 L18 12Z" fill="#e5263f"/><circle r="6" fill="#ffd23f"/></g>'; }) +

                // Pizarra con el logo de Bolik
                at(800, 240, 1, '<g class="k66x-b-board">' +
                    '<rect x="-280" y="-160" width="560" height="320" rx="14" fill="#fff" stroke="#b0bec5" stroke-width="10"/>' +
                    '<image class="k66x-b-logo" href="' + ctx.logos.bolik + '" x="-150" y="-138" width="300" height="182" preserveAspectRatio="xMidYMid meet"/>' +
                    '<path class="k66x-b-draw" pathLength="1" d="M-220 96 C-180 56-140 136-100 96 S-20 56 20 96 S100 136 140 96 S200 56 232 92" stroke="#e5263f" stroke-width="8" fill="none" stroke-linecap="round" stroke-dasharray="1 1" stroke-dashoffset="1"/>' +
                    '<g class="k66x-b-draw-stars">' + stars(5, 9, [-230, 110, 460, 30], '#22b968') + '</g>' +
                    '<rect x="-120" y="160" width="240" height="12" rx="6" fill="#90a4ae"/>' +
                '</g>') +

                // Escritorio izquierdo
                '<g class="k66x-b-desk">' +
                    '<rect x="100" y="590" width="430" height="22" rx="6" fill="#8d6e63"/>' +
                    '<rect x="120" y="612" width="120" height="96" fill="#795548"/><rect x="490" y="612" width="22" height="96" fill="#795548"/>' +
                    '<path d="M150 640 H210 M150 676 H210" stroke="#5d4037" stroke-width="5" stroke-linecap="round"/>' +
                    at(320, 590, 1,
                        '<rect x="-110" y="-172" width="220" height="142" rx="10" fill="#263238"/>' +
                        '<rect x="-100" y="-162" width="200" height="122" rx="4" fill="url(#k66x-b-screen)"/>' +
                        '<text class="k66x-blink" x="0" y="-110" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="800" fill="#ffd23f">¡Felices</text>' +
                        '<text x="0" y="-74" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="800" fill="#fff">Fiestas!</text>' +
                        '<rect x="-14" y="-30" width="28" height="22" fill="#455a64"/><rect x="-52" y="-10" width="104" height="10" rx="5" fill="#455a64"/>') +
                    at(160, 590, 1, '<rect x="-18" y="-42" width="36" height="42" rx="7" fill="#e5263f"/><path d="M18-34 q17 0 17 13 q0 13-17 13" stroke="#e5263f" stroke-width="6" fill="none"/>' +
                        '<path class="k66x-twinkle" d="M-6-50 q-8-12 0-24 M6-52 q8-12 0-24" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>') +
                    at(470, 590, 0.34, '<use href="#k66x-tree"/>') +
                '</g>' +

                // Escritorio derecho con impresora
                '<g class="k66x-b-desk">' +
                    '<rect x="1080" y="590" width="440" height="22" rx="6" fill="#8d6e63"/>' +
                    '<rect x="1100" y="612" width="22" height="96" fill="#795548"/><rect x="1380" y="612" width="120" height="96" fill="#795548"/>' +
                    at(1220, 590, 1, '<g class="k66x-b-card">' +
                            '<rect x="-46" y="-74" width="92" height="66" rx="4" fill="#fff" stroke="#e5263f" stroke-width="4"/>' +
                            '<text x="0" y="-46" text-anchor="middle" font-family="Segoe Script, cursive" font-size="16" font-weight="700" fill="#e5263f">Feliz</text>' +
                            '<text x="0" y="-24" text-anchor="middle" font-family="Segoe Script, cursive" font-size="16" font-weight="700" fill="#1f8a4c">Navidad</text>' +
                        '</g>' +
                        '<rect x="-90" y="-80" width="180" height="80" rx="12" fill="#eceff1" stroke="#b0bec5" stroke-width="4"/>' +
                        '<rect x="-62" y="-90" width="124" height="14" rx="4" fill="#cfd8dc"/>' +
                        '<circle class="k66x-blink" cx="66" cy="-40" r="6" fill="#22b968"/><rect x="-60" y="-34" width="90" height="10" rx="5" fill="#cfd8dc"/>') +
                    at(1420, 590, 1, '<rect x="-70" y="-120" width="140" height="96" rx="8" fill="#263238"/>' +
                        '<rect x="-62" y="-112" width="124" height="80" rx="4" fill="url(#k66x-b-screen)"/>' +
                        '<g class="k66x-twinkle"><use href="#k66x-star" transform="translate(0 -72) scale(1.4)" fill="#ffd23f"/></g>' +
                        '<rect x="-10" y="-24" width="20" height="16" fill="#455a64"/><rect x="-36" y="-10" width="72" height="10" rx="5" fill="#455a64"/>') +
                '</g>' +

                // Clips de colores que caen
                clip(260, 892, 20, '#e5263f') + clip(590, 896, -30, '#22b968') + clip(760, 890, 70, '#ffd23f') +
                clip(1010, 894, -60, '#4cc9f0') + clip(1170, 890, 35, '#f72585') + clip(1330, 896, -15, '#ff8c42') +
                clip(1490, 892, 50, '#b388ff') + clip(120, 890, -45, '#3ddc97') +

                // Desfile de bolígrafos y lápices
                marcher(360, 'k66x-pen', '#1e5bd8', 0.62) +
                marcher(480, 'k66x-pencil', null, 0.62) +
                marcher(600, 'k66x-pen', '#e5263f', 0.62) +
                marcher(720, 'k66x-pen', '#263238', 0.62) +
                marcher(840, 'k66x-pencil', null, 0.62) +
                marcher(960, 'k66x-pen', '#22b968', 0.62) +
            '</svg>';
        },
        animate: function (root, gsap) {
            var q = function (selector) { return root.querySelectorAll(selector); };
            var tl = gsap.timeline();
            tl.from(q('.k66x-b-board'), { scaleY: 0, transformOrigin: '50% 0%', duration: 0.55, ease: 'back.out(1.6)' }, 0)
              .from(q('.k66x-b-logo'), { scale: 0, opacity: 0, transformOrigin: '50% 50%', duration: 0.7, ease: 'back.out(2.2)' }, 0.35)
              .from(q('.k66x-b-desk'), { y: 260, opacity: 0, duration: 0.6, stagger: 0.15, ease: 'power3.out' }, 0.1)
              .from(q('.k66x-b-bulb'), { scale: 0, transformOrigin: '50% 0%', duration: 0.4, stagger: 0.05, ease: 'back.out(3)' }, 0.2)
              .fromTo(q('.k66x-b-draw'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.5, ease: 'power1.inOut', immediateRender: true }, 0.7)
              .from(q('.k66x-b-draw-stars g'), { scale: 0, opacity: 0, transformOrigin: '50% 50%', duration: 0.4, stagger: 0.08, ease: 'back.out(3)' }, 2)
              .to(q('.k66x-b-card'), { y: -104, duration: 1.2, ease: 'power1.inOut' }, 1.2)
              .to(q('.k66x-b-card'), { rotation: -8, transformOrigin: '50% 100%', yoyo: true, repeat: 3, duration: 0.25 }, 2.4)
              .fromTo(q('.k66x-b-marcher'), { x: -2200 }, { x: 0, duration: 2.1, stagger: 0.1, ease: 'power1.out', immediateRender: true }, 0.5)
              .to(q('.k66x-b-hop'), { y: -38, yoyo: true, repeat: 11, duration: 0.16, ease: 'power1.out', stagger: 0.05 }, 0.5)
              .to(q('.k66x-b-hop'), { rotation: -24, transformOrigin: '50% 100%', yoyo: true, repeat: 1, duration: 0.3, stagger: 0.06, ease: 'sine.inOut' }, 3.1)
              .from(q('.k66x-b-clip'), { y: -900, rotation: -260, duration: 1.1, stagger: 0.07, ease: 'bounce.out' }, 1)
              .set({}, {}, 4.5);
            return tl;
        }
    };

    /* ---------------------------------------------------------------------
       Trineo de Santa con renos (mira a la derecha)
       --------------------------------------------------------------------- */
    function sleigh() {
        var deer = function (x, y, delay, rudolph) {
            return '<g transform="translate(' + x + ' ' + y + ')"><g class="k66x-deer-bob" style="--d:' + delay + 's">' +
                '<use href="#k66x-deer"/>' +
                (rudolph ? '<circle class="k66x-rudolph" cx="82" cy="-45" r="7" fill="#ff1744"/>' : '') +
            '</g></g>';
        };
        return '' +
        '<svg viewBox="0 -120 760 250" aria-hidden="true">' +
            '<defs>' +
                '<g id="k66x-deer">' +
                    '<g stroke="#5d3a1e" stroke-width="7" stroke-linecap="round"><path class="k66x-leg-a" d="M-30 12 v34"/><path class="k66x-leg-b" d="M22 12 v34"/></g>' +
                    '<ellipse cx="0" cy="0" rx="44" ry="20" fill="#a0673a"/>' +
                    '<ellipse cx="4" cy="8" rx="30" ry="10" fill="#d9a066"/>' +
                    '<circle cx="-44" cy="-8" r="7" fill="#f5e6d3"/>' +
                    '<path d="M30-8 Q44-30 52-44" stroke="#a0673a" stroke-width="16" stroke-linecap="round" fill="none"/>' +
                    '<path d="M54-60 Q50-84 38-92 M48-80 L36-80 M62-60 Q68-86 82-92 M68-80 L80-76" stroke="#e0b77a" stroke-width="4.5" fill="none" stroke-linecap="round"/>' +
                    '<ellipse cx="60" cy="-48" rx="18" ry="13" fill="#a0673a"/>' +
                    '<ellipse cx="74" cy="-44" rx="10" ry="7.5" fill="#c68b59"/>' +
                    '<circle cx="82" cy="-45" r="5" fill="#3e2723"/>' +
                    '<circle cx="60" cy="-52" r="2.8" fill="#1b0f08"/>' +
                    '<ellipse cx="48" cy="-58" rx="9" ry="4" fill="#8a5530" transform="rotate(-30 48 -58)"/>' +
                    '<rect x="16" y="-20" width="9" height="40" rx="3" fill="#c62828"/><circle cx="20" cy="22" r="5.5" fill="#ffd23f"/>' +
                    '<g stroke="#5d3a1e" stroke-width="7" stroke-linecap="round"><path class="k66x-leg-b" d="M-18 12 v34"/><path class="k66x-leg-a" d="M32 12 v34"/></g>' +
                '</g>' +
            '</defs>' +
            '<path d="M262 18 Q330 44 372 14 Q450 40 506 6 Q580 36 640 14" stroke="#ffd23f" stroke-width="3" fill="none"/>' +
            deer(380, 24, -0.1, false) + deer(510, 14, -0.25, false) + deer(640, 20, 0, true) +
            '<g class="k66x-santa">' +
                '<path d="M30 40 Q18-34 72-44 Q114-34 104 40Z" fill="#6d4c41"/>' +
                '<rect x="40" y="-46" width="26" height="26" rx="3" fill="#22b968"/><rect x="66" y="-58" width="24" height="30" rx="3" fill="#4cc9f0"/>' +
                '<path d="M40-33 H66 M53-46 V-20" stroke="#ffd23f" stroke-width="4"/>' +
                '<path d="M110 50 Q104-10 150-22 Q192-10 190 50Z" fill="#e5263f"/>' +
                '<rect x="108" y="16" width="82" height="11" fill="#263238"/><rect x="141" y="14" width="15" height="15" fill="#ffd23f"/>' +
                '<g class="k66x-wave"><path d="M182-2 Q208-22 212-50" stroke="#e5263f" stroke-width="14" stroke-linecap="round" fill="none"/><circle cx="212" cy="-54" r="9" fill="#fff"/></g>' +
                '<circle cx="156" cy="-40" r="21" fill="#ffd1b3"/>' +
                '<path d="M135-38 Q140 2 157 6 Q176 2 178-38 Q157-24 135-38Z" fill="#fff"/>' +
                '<path d="M144-30 Q156-24 168-30" stroke="#fff" stroke-width="7" stroke-linecap="round"/>' +
                '<circle cx="156" cy="-33" r="4" fill="#f48fb1"/>' +
                '<circle cx="149" cy="-44" r="2.6" fill="#1b0f08"/><circle cx="164" cy="-44" r="2.6" fill="#1b0f08"/>' +
                '<path d="M134-48 Q150-92 198-74 Q172-68 178-48Z" fill="#e5263f"/>' +
                '<rect x="132" y="-55" width="50" height="13" rx="6.5" fill="#fff"/><circle cx="200" cy="-74" r="9" fill="#fff"/>' +
            '</g>' +
            '<path d="M20 30 H220 Q250 30 248 0 L262-6 Q272 62 220 72 H42 Q8 72 20 30Z" fill="#c62828" stroke="#ffd23f" stroke-width="4"/>' +
            '<path d="M40 44 H210" stroke="#ffd23f" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round"/>' +
            '<path d="M60 72 V94 M190 72 V94" stroke="#ffd23f" stroke-width="6"/>' +
            '<path d="M8 94 H232 Q272 94 274 62" stroke="#ffd23f" stroke-width="7" fill="none" stroke-linecap="round"/>' +
        '</svg>';
    }

    window.K66NavidadEscenas = {
        colors: COLORS,
        sprite: sprite,
        intro: intro,
        scenes: [graco, escocesa, bolik],
        sleigh: sleigh
    };
}());
