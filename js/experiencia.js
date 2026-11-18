











(function () {
    'use strict';

    const movimientoReducido =
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;




    function iniciarNav() {
        const nav = document.getElementById('nav-principal');
        const toggle = document.getElementById('nav-toggle');
        const links = document.getElementById('nav-links');
        if (!nav) return;


        const alScrollear = () => {
            nav.classList.toggle('nav-visible', window.scrollY > 60);
        };
        window.addEventListener('scroll', alScrollear, { passive: true });
        alScrollear();

        if (!toggle || !links) return;

        const cerrar = () => {
            links.classList.remove('abierto');
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('aria-label', 'Abrir menú');
            document.body.classList.remove('menu-abierto');
        };

        const abrir = () => {
            links.classList.add('abierto');
            toggle.setAttribute('aria-expanded', 'true');
            toggle.setAttribute('aria-label', 'Cerrar menú');
            document.body.classList.add('menu-abierto');
        };

        toggle.addEventListener('click', () => {
            const abierto = toggle.getAttribute('aria-expanded') === 'true';
            if (abierto) cerrar();
            else abrir();
        });


        links.querySelectorAll('a').forEach((a) => a.addEventListener('click', cerrar));


        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && links.classList.contains('abierto')) {
                cerrar();
                toggle.focus();
            }
        });


        document.addEventListener('click', (e) => {
            if (links.classList.contains('abierto') && !nav.contains(e.target)) {
                cerrar();
            }
        });


        window.addEventListener('resize', () => {
            if (window.innerWidth > 850) cerrar();
        });
    }





    function iniciarTabs() {
        const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
        if (tabs.length === 0) return;

        const seleccionar = (tab) => {
            tabs.forEach((t) => {
                const activo = t === tab;
                t.setAttribute('aria-selected', activo ? 'true' : 'false');
                t.tabIndex = activo ? 0 : -1;
                const panel = document.getElementById(t.getAttribute('aria-controls'));
                if (panel) {
                    panel.hidden = !activo;
                    panel.classList.toggle('oculto', !activo);
                }
            });
        };

        tabs.forEach((tab, i) => {
            tab.addEventListener('click', () => seleccionar(tab));
            tab.addEventListener('keydown', (e) => {
                let destino = null;
                if (e.key === 'ArrowRight') destino = tabs[(i + 1) % tabs.length];
                if (e.key === 'ArrowLeft') destino = tabs[(i - 1 + tabs.length) % tabs.length];
                if (e.key === 'Home') destino = tabs[0];
                if (e.key === 'End') destino = tabs[tabs.length - 1];
                if (destino) {
                    e.preventDefault();
                    seleccionar(destino);
                    destino.focus();
                }
            });
        });
    }




    function iniciarTituloHero() {
        const titulo = document.getElementById('hero-titulo');
        if (!titulo || movimientoReducido) return;

        const palabras = titulo.textContent.trim().split(/\s+/);
        titulo.textContent = '';
        palabras.forEach((palabra, i) => {
            const span = document.createElement('span');
            span.className = 'hero-titulo-palabra';
            span.style.setProperty('--i', String(i));
            span.textContent = palabra;
            titulo.appendChild(span);
            titulo.appendChild(document.createTextNode(' '));
        });


        requestAnimationFrame(() => {
            requestAnimationFrame(() => titulo.classList.add('titulo-listo'));
        });
    }






    function iniciarFotosEntorno() {
        document.querySelectorAll('[data-foto]').forEach((slot) => {
            const archivo = slot.getAttribute('data-foto');
            if (!archivo) return;
            const img = new Image();
            img.onload = () => {
                slot.style.backgroundImage = `url("${archivo}")`;
                slot.classList.add('foto-real');
            };

            img.src = archivo;
        });
    }




    const arrancar = () => {
        iniciarNav();
        iniciarTabs();
        iniciarTituloHero();
        iniciarFotosEntorno();
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', arrancar);
    } else {
        arrancar();
    }
})();
