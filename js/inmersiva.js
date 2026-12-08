"use strict";










const Inmersiva = (() => {
    const movimientoOK = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const punteroFino = window.matchMedia('(pointer: fine)').matches;




    function iniciarReveals() {
        if (!movimientoOK || !('IntersectionObserver' in window)) return;

        const objetivos = [
            ...document.querySelectorAll('.method-title'),
            ...document.querySelectorAll('.space-card'),
            ...document.querySelectorAll('.footer-section h2'),
            ...document.querySelectorAll('.footer-subtitle'),
            ...document.querySelectorAll('.booking-form'),
            ...document.querySelectorAll('.direct-phone'),
        ];


        const grupos = new Map();
        objetivos.forEach((el) => {
            const padre = el.parentElement;
            const indice = grupos.get(padre) ?? 0;
            grupos.set(padre, indice + 1);
            el.classList.add('reveal');
            el.style.setProperty('--reveal-delay', `${Math.min(indice * 90, 400)}ms`);
        });

        const observer = new IntersectionObserver(
            (entradas) => {
                entradas.forEach((entrada) => {
                    if (entrada.isIntersecting) {
                        entrada.target.classList.add('reveal-visible');
                        observer.unobserve(entrada.target);
                    }
                });
            },
            { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
        );

        objetivos.forEach((el) => observer.observe(el));
    }




    function iniciarProgreso() {
        if (!movimientoOK) return;
        const barra = document.createElement('div');
        barra.className = 'progreso-scroll';
        barra.setAttribute('aria-hidden', 'true');
        document.body.appendChild(barra);

        let pendiente = false;
        const actualizar = () => {
            const maximo = document.documentElement.scrollHeight - window.innerHeight;
            const avance = maximo > 0 ? window.scrollY / maximo : 0;
            barra.style.transform = `scaleX(${Math.min(Math.max(avance, 0), 1)})`;
            pendiente = false;
        };
        window.addEventListener(
            'scroll',
            () => {
                if (!pendiente) {
                    pendiente = true;
                    requestAnimationFrame(actualizar);
                }
            },
            { passive: true },
        );
        actualizar();
    }




    function iniciarCursor() {
        if (!movimientoOK || !punteroFino) return;

        const punto = document.createElement('div');
        punto.className = 'cursor-brillo';
        punto.setAttribute('aria-hidden', 'true');
        document.body.appendChild(punto);

        let x = 0;
        let y = 0;
        let pendiente = false;
        const pintar = () => {
            punto.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
            pendiente = false;
        };

        document.addEventListener(
            'mousemove',
            (e) => {
                x = e.clientX;
                y = e.clientY;
                punto.classList.add('cursor-activo');
                if (!pendiente) {
                    pendiente = true;
                    requestAnimationFrame(pintar);
                }
            },
            { passive: true },
        );

        document.addEventListener('mouseleave', () => punto.classList.remove('cursor-activo'));


        document.addEventListener('mouseover', (e) => {
            if (e.target.closest('a, button, input, label, .space-card')) {
                punto.classList.add('cursor-encima');
            }
        });
        document.addEventListener('mouseout', (e) => {
            if (e.target.closest('a, button, input, label, .space-card')) {
                punto.classList.remove('cursor-encima');
            }
        });
    }




    function iniciarTilt() {
        if (!movimientoOK || !punteroFino) return;
        const MAXIMO = 6;

        document.querySelectorAll('.space-card').forEach((tarjeta) => {
            tarjeta.addEventListener(
                'mousemove',
                (e) => {
                    const rect = tarjeta.getBoundingClientRect();
                    const px = (e.clientX - rect.left) / rect.width - 0.5;
                    const py = (e.clientY - rect.top) / rect.height - 0.5;
                    tarjeta.style.setProperty('--ry', `${px * MAXIMO * 2}deg`);
                    tarjeta.style.setProperty('--rx', `${-py * MAXIMO * 2}deg`);
                },
                { passive: true },
            );
            tarjeta.addEventListener('mouseleave', () => {
                tarjeta.style.setProperty('--rx', '0deg');
                tarjeta.style.setProperty('--ry', '0deg');
            });
        });
    }





    function iniciarLightbox() {


        const tarjetas = [...document.querySelectorAll('[data-images]')].filter((t) => t.dataset.images);
        if (tarjetas.length === 0) return;

        let overlay = null;
        let focoAnterior = null;
        let actuales = [];
        let indice = 0;

        const pintar = () => {
            overlay.querySelector('img').src = actuales[indice];
            overlay.querySelector('.lightbox-pie').textContent = `${indice + 1} / ${actuales.length}`;

            [indice - 1, indice + 1].forEach((i) => {
                const v = actuales[(i + actuales.length) % actuales.length];
                if (v) new Image().src = v;
            });
        };

        const cerrar = () => {
            if (!overlay) return;
            overlay.remove();
            overlay = null;
            document.body.classList.remove('lightbox-abierto');
            document.removeEventListener('keydown', manejarTeclado);
            if (focoAnterior) focoAnterior.focus();
        };

        const mover = (paso) => {
            indice = (indice + paso + actuales.length) % actuales.length;
            pintar();
        };

        const manejarTeclado = (e) => {
            if (e.key === 'Escape') cerrar();
            if (e.key === 'ArrowLeft') mover(-1);
            if (e.key === 'ArrowRight') mover(1);
        };

        const abrir = (tarjeta, foco) => {
            try {
                actuales = JSON.parse(tarjeta.dataset.images);
            } catch {
                return;
            }
            if (!Array.isArray(actuales) || actuales.length === 0) return;

            const imagenFoco = tarjeta.querySelector('.card-img');

            const nombreActual = imagenFoco ? decodeURIComponent(imagenFoco.src.split('/').pop() || '') : '';
            const encontrada = actuales.findIndex((u) => u.endsWith(nombreActual));
            indice = encontrada >= 0 ? encontrada : 0;

            focoAnterior = foco;
            overlay = document.createElement('div');
            overlay.className = 'lightbox';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-label', 'Galería de imágenes');
            const btnCerrar = document.createElement('button');
            btnCerrar.className = 'lightbox-cerrar';
            btnCerrar.type = 'button';
            btnCerrar.setAttribute('aria-label', 'Cerrar galería');
            btnCerrar.textContent = '✕';

            const btnAnterior = document.createElement('button');
            btnAnterior.className = 'lightbox-btn lightbox-anterior';
            btnAnterior.type = 'button';
            btnAnterior.setAttribute('aria-label', 'Imagen anterior');
            btnAnterior.textContent = '‹';

            const imagenGrande = document.createElement('img');
            imagenGrande.alt = imagenFoco?.alt || 'Vista del refugio';

            const btnSiguiente = document.createElement('button');
            btnSiguiente.className = 'lightbox-btn lightbox-siguiente';
            btnSiguiente.type = 'button';
            btnSiguiente.setAttribute('aria-label', 'Imagen siguiente');
            btnSiguiente.textContent = '›';

            const pie = document.createElement('p');
            pie.className = 'lightbox-pie';
            pie.setAttribute('aria-live', 'polite');

            overlay.append(btnCerrar, btnAnterior, imagenGrande, btnSiguiente, pie);
            document.body.appendChild(overlay);
            document.body.classList.add('lightbox-abierto');

            overlay.querySelector('.lightbox-cerrar').addEventListener('click', cerrar);
            overlay.querySelector('.lightbox-anterior').addEventListener('click', () => mover(-1));
            overlay.querySelector('.lightbox-siguiente').addEventListener('click', () => mover(1));
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) cerrar();
            });


            let xTacto = null;
            overlay.addEventListener('touchstart', (e) => { xTacto = e.touches[0].clientX; }, { passive: true });
            overlay.addEventListener('touchend', (e) => {
                if (xTacto === null) return;
                const delta = e.changedTouches[0].clientX - xTacto;
                if (Math.abs(delta) > 45) mover(delta > 0 ? -1 : 1);
                xTacto = null;
            }, { passive: true });

            document.addEventListener('keydown', manejarTeclado);
            overlay.querySelector('.lightbox-cerrar').focus();
            pintar();
        };

        tarjetas.forEach((tarjeta) => {
            const imagen = tarjeta.querySelector('.card-img');
            if (!imagen) return;
            imagen.style.cursor = 'zoom-in';
            imagen.setAttribute('tabindex', '0');
            imagen.setAttribute('role', 'button');
            imagen.setAttribute('aria-label', `Ampliar: ${imagen.alt}`);
            imagen.addEventListener('click', () => abrir(tarjeta, imagen));
            imagen.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    abrir(tarjeta, imagen);
                }
            });
        });
    }





    function iniciarContadorNoches() {
        const contenedor = document.getElementById('contador-noches');
        const checkin = document.getElementById('checkin');
        const checkout = document.getElementById('checkout');
        if (!contenedor || !checkin || !checkout) return;

        const calcular = () => {
            if (!checkin.value || !checkout.value) {
                contenedor.classList.add('oculto');
                contenedor.classList.remove('visible');
                return;
            }
            const a = Date.parse(`${checkin.value}T00:00:00`);
            const b = Date.parse(`${checkout.value}T00:00:00`);
            const noches = Math.round((b - a) / 86400000);
            if (!Number.isFinite(noches) || noches <= 0) {
                contenedor.classList.add('oculto');
                contenedor.classList.remove('visible');
                return;
            }

            contenedor.textContent = '';
            contenedor.appendChild(document.createTextNode('🌿 '));
            const fuerte = document.createElement('strong');
            fuerte.textContent = String(noches);
            contenedor.appendChild(fuerte);
            contenedor.appendChild(document.createTextNode(
                noches === 1 ? ' noche seleccionada' : ' noches seleccionadas',
            ));
            contenedor.classList.remove('oculto');
            contenedor.classList.add('visible');
        };

        checkin.addEventListener('change', calcular);
        checkout.addEventListener('change', calcular);
    }




    function iniciarCheckExito() {
        const mensaje = document.getElementById('mensaje-exito');
        if (!mensaje || !('MutationObserver' in window)) return;

        let animado = false;
        const observer = new MutationObserver(() => {
            const visible = !mensaje.classList.contains('oculto');
            if (visible && !animado) {
                animado = true;
                const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('class', 'exito-check');
                svg.setAttribute('viewBox', '0 0 52 52');
                svg.setAttribute('aria-hidden', 'true');
                const circulo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                circulo.setAttribute('cx', '26');
                circulo.setAttribute('cy', '26');
                circulo.setAttribute('r', '24');
                circulo.setAttribute('fill', 'none');
                circulo.setAttribute('stroke', '#25D366');
                circulo.setAttribute('stroke-width', '2.5');
                circulo.setAttribute('opacity', '0.55');

                const trazo = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                trazo.setAttribute('class', 'check-trazo');
                trazo.setAttribute('d', 'M15 27 L23 35 L38 19');
                trazo.setAttribute('fill', 'none');
                trazo.setAttribute('stroke', '#25D366');
                trazo.setAttribute('stroke-width', '3.5');
                trazo.setAttribute('stroke-linecap', 'round');
                trazo.setAttribute('stroke-linejoin', 'round');

                svg.append(circulo, trazo);
                mensaje.prepend(svg);
            }
            if (!visible) animado = false;
        });
        observer.observe(mensaje, { attributes: true, attributeFilter: ['class'] });
    }


    const iniciar = () => {
        iniciarReveals();
        iniciarProgreso();
        iniciarCursor();
        iniciarTilt();
        iniciarLightbox();
        iniciarContadorNoches();
        iniciarCheckExito();
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar);
    } else {
        iniciar();
    }

    return { iniciar };
})();
