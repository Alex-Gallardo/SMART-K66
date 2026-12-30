/* Ventana "Cargando…" compartida por Analytics y Consultas y reportes. */
(function () {
    "use strict";
    // Solo se muestra si la espera pasa de RETARDO; una vez visible dura al menos MINIMO para no parpadear.
    // ENLACE une consultas seguidas (por ejemplo, alcance y panel) y tras LARGA se puede continuar sin esperar.
    var RETARDO = 250, MINIMO = 400, ENLACE = 120, LARGA = 10000;
    var activas = 0, tanda = 0, mostradaEn = 0, foco = null, relojAbrir, relojCerrar, relojLarga, ventana, texto, seguir;

    function crear() {
        ventana = document.createElement("dialog");
        ventana.className = "gce-espera"; ventana.tabIndex = -1;
        ventana.setAttribute("aria-labelledby", "gce-titulo"); ventana.setAttribute("aria-describedby", "gce-texto");
        ventana.innerHTML = '<i class="gce-spinner" aria-hidden="true"></i><strong id="gce-titulo">Cargando…</strong><p id="gce-texto" aria-live="polite"></p><button type="button" hidden>Continuar sin esperar</button>';
        texto = ventana.querySelector("p"); seguir = ventana.querySelector("button");
        ventana.addEventListener("cancel", function (evento) { evento.preventDefault(); if (!seguir.hidden) descartar(); });
        seguir.addEventListener("click", descartar);
        document.body.appendChild(ventana);
    }
    function mostrar(mensaje) {
        if (!ventana) crear();
        if (ventana.open) return;
        texto.textContent = mensaje; seguir.hidden = true;
        ventana.showModal(); mostradaEn = Date.now();
        relojLarga = setTimeout(function () { texto.textContent = "SAP está tardando más de lo habitual"; seguir.hidden = false; }, LARGA);
    }
    function ocultar() {
        clearTimeout(relojAbrir); clearTimeout(relojCerrar); clearTimeout(relojLarga);
        if (!ventana || !ventana.open) return;
        ventana.close();
        // Un botón deshabilitado durante la consulta pierde el foco; se devuelve para seguir con el teclado.
        if (foco && foco.isConnected && !foco.disabled && (!document.activeElement || document.activeElement === document.body)) foco.focus({ preventScroll: true });
    }
    // Las consultas en curso siguen, pero dejan de retener la ventana.
    function descartar() { tanda++; activas = 0; ocultar(); }
    // Devuelve la función que marca el final de la espera.
    function iniciar(mensaje) {
        var propia = tanda, terminada = false;
        clearTimeout(relojCerrar);
        if (++activas === 1 && !(ventana && ventana.open)) {
            foco = document.activeElement;
            relojAbrir = setTimeout(function () { mostrar(mensaje || "Consultando información de SAP"); }, RETARDO);
        }
        return function () {
            if (terminada || propia !== tanda) return;
            terminada = true;
            if (--activas) return;
            if (!ventana || !ventana.open) { clearTimeout(relojAbrir); return; }
            relojCerrar = setTimeout(ocultar, Math.max(ENLACE, MINIMO - (Date.now() - mostradaEn)));
        };
    }
    // Descarga con fetch: el navegador no avisa cuándo termina una descarga hecha con un enlace, y un error sacaría de la pantalla.
    async function descargar(direccion, nombre) {
        var terminar = iniciar("Preparando el archivo");
        try {
            var respuesta = await fetch(direccion, { credentials: "same-origin", cache: "no-store" });
            if (respuesta.redirected && /login/i.test(respuesta.url)) { window.location.href = respuesta.url; throw new Error("La sesión terminó."); }
            if (!respuesta.ok) {
                var detalle = null;
                try { detalle = (await respuesta.json()).error; } catch (_) { }
                throw new Error(detalle || "No fue posible preparar el archivo.");
            }
            var encabezado = /filename="?([^";]+)/i.exec(respuesta.headers.get("Content-Disposition") || "");
            var temporal = URL.createObjectURL(await respuesta.blob()), enlace = document.createElement("a");
            enlace.href = temporal; enlace.download = encabezado ? encabezado[1] : nombre;
            document.body.appendChild(enlace); enlace.click(); enlace.remove();
            setTimeout(function () { URL.revokeObjectURL(temporal); }, 1000);
        } finally { terminar(); }
    }
    window.GerenciaComercialEspera = { iniciar: iniciar, descartar: descartar, descargar: descargar };
}());
