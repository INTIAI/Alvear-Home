# 🌿 Alvear Home Colón — Ecosistema Digital & Orquestación de Reservas

**Sitio en producción:** https://alvear-home.pages.dev

Este repositorio contiene la arquitectura, el código fuente y la lógica de integración backend de la plataforma oficial para **Alvear Home Colón**. Desarrollado bajo los estándares de ingeniería de software, ciberseguridad y automatización cognitiva de **INTI AI**.

El proyecto trasciende la clásica *Landing Page* estática para convertirse en un **motor de captación orquestado**, combinando desarrollo nativo de alto rendimiento (Zero-Dependencies) con principios de Neuroventas y enrutamiento asíncrono de datos.

---

## 🚀 Arquitectura Técnica y Orquestación

Para garantizar escalabilidad, seguridad y tiempos de respuesta ultra-bajos, el ecosistema fue construido eludiendo frameworks pesados, apostando por una base sólida y auditable:

* **JavaScript Vanilla (ES6+) y Fetch API:** Lógica de estado y peticiones asíncronas (`async/await`) manejadas nativamente. Reducción absoluta de dependencias de terceros, minimizando vectores de ataque y deuda técnica.
* **Orquestación y Webhooks (Microservicios):** Integración directa con **Make.com** mediante un *Custom Webhook*. El front-end empaqueta la data validada (JSON payload) y la delega a un enrutador lógico en la nube, separando la capa de presentación de la lógica de negocio.
* **Manejo de Errores y Resiliencia:** Bloques `try...catch...finally` implementados para prever fallos de red del cliente, asegurando una degradación elegante de la UI (User Interface) y recuperación automática del estado de los botones.

---

## 🧠 Neuroventas y Optimización de Conversión (CRO)

El código no solo procesa datos, sino que está diseñado bajo principios de ciencias cognitivas para guiar la decisión del usuario:

* **Fricción Cero en UI:** Despliegue dinámico de campos del formulario. El usuario se compromete con la acción ("Solicitar Presupuesto") antes de enfrentarse a la carga cognitiva de llenar sus datos personales.
* **Copywriting Integrado en el Código:** Estados de botones dinámicos (`"ENVIANDO SOLICITUD..."`) y mensajes de error amigables. Eliminación de jerga técnica bancaria en favor de un lenguaje tangible (*"el valor de una noche"*), reduciendo el nivel de estrés en la etapa de pago.
* **Validación en Tiempo Real:** Filtros lógicos que previenen errores humanos (ej. impedir que el *checkout* sea anterior al *check-in*) y protegen el embudo de ventas de grupos que excedan la capacidad del refugio.

---

## 🔒 Pila de Seguridad (Defensa en Profundidad)

* **Sanitización Estricta (Regex):** Expresiones Regulares en el front-end que bloquean inyecciones XSS y caracteres inválidos antes de que el paquete de red sea construido. Protege la base de datos de los agentes orquestadores.
* **Aislamiento de Inyección Visual:** Ausencia total de estilos en línea (*inline styles*). Separación absoluta entre la capa semántica (`HTML5`) y la capa de presentación (`CSS3`).
* **Protección de Origen (Anti-Tabnabbing):** Todos los hipervínculos salientes a canales externos cuentan con los atributos de seguridad estricta `target="_blank" rel="noopener noreferrer"`.

---

## 🏁 Escalabilidad y Futuro (AI-Ready)

Este ecosistema ha sido diseñado modularmente para escalar. La infraestructura actual es la base ideal para la futura conexión de **Agentes de IA (LLMs)** en el flujo de Make.com. Gracias a la pureza de la extracción de datos, el sistema está preparado para que un agente cognitivo lea el *payload*, evalúe el perfil del cliente y redacte respuestas 100% hiper-personalizadas sin intervención humana.

---
*Ingeniería, Marketing y Ecosistemas Digitales — INTI AI, 2026.*
