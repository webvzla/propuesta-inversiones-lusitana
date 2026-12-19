# Seguridad del Club · revisión y qué activar a mano

Estado: revisión hecha sobre el código y las migraciones del repositorio y sobre una base Postgres real de pruebas.
No es una auditoría externa. Lo que depende de servicios reales (GoTrue de Supabase, Turnstile, el plan de pago) se marca **«comprobar en vivo»**.

## 1. Cómo está protegido (y cómo se comprueba)

| Capa | Qué hace | Prueba automática |
|---|---|---|
| RLS y permisos | Las 9 tablas del esquema `club` tienen RLS activa, **sin políticas** y sin permisos para `anon`/`authenticated`. Nadie lee ni escribe tablas desde la API. | `security.test.mjs` · «RLS…» y «ni siquiera con un rol de la API…» |
| Esquema cerrado | `anon` y `authenticated` no tienen `USAGE` sobre `club`. Las funciones internas no son ejecutables por esos roles (migración 2). | «ninguna función interna…» |
| API mínima | Solo 13 funciones `public.club_*`, todas `SECURITY DEFINER` con `search_path` vacío. Solo `club_get_config` es pública; el resto exige sesión. | «funciones: todas…», «permisos de ejecución…» |
| Personal | La identidad sale del token (`auth.uid()`), nunca de un dato que mande el navegador. El nombre que queda en cada movimiento lo pone el servidor. | «matriz de permisos…», «cuenta con correo… que NO es del personal…» |
| Clientes | Una sesión anónima solo ve las tarjetas que tiene vinculadas. Conocer un código no da acceso. | «un cliente no puede ver, anular, recuperar ni borrar…» |
| Sellos y canjes | Solo el personal activo los registra. Los movimientos son de solo añadir (un *trigger* impide editar y borrar, también al propietario de la base). | «un cliente no puede sumarse sellos…», «los movimientos no se pueden modificar…» |
| Duplicados | `(tarjeta, id de acción)` es clave primaria: un reintento no duplica. Un bloqueo por tarjeta ordena las acciones simultáneas. Un comprobante solo pertenece a una tarjeta (restricción de exclusión + bloqueo por comprobante). | Pruebas de comprobantes y de carga: 12 cajeros en paralelo sobre 6 tarjetas dejan exactamente 1 registro, sin interbloqueos. |
| Canje | Repetir el comprobante del canje no entrega otro premio ni suma sello al ciclo siguiente. | «canje de Mecánicos: reenviar el ticket… en paralelo» |
| Recuperación | Código de 8 cifras que emite el personal, guardado con *hash*, vale una vez, 15 minutos y 5 intentos. Hace falta el teléfono registrado **y** el código. Emitir uno nuevo anula el anterior. | «recuperar…» (9 pruebas) |
| MFA | Con un factor TOTP verificado, el servidor solo trata la cuenta como personal si la sesión es `aal2`. Interruptor `mfa_required` para exigirlo a todos. | «MFA…» (7 pruebas) y `e2e-security.cjs` |
| Catálogo | Las migraciones no mencionan el catálogo y solo crean funciones `club_*` en `public`. | «las migraciones del Club no mencionan…» |

## 2. Hallazgos de esta revisión

**Corregidos**
1. *Funciones internas con permiso `EXECUTE` para PUBLIC.* Hoy eran inalcanzables (el esquema no tiene acceso) pero lo correcto es cerrarlas. Corregido en la migración 2 (`20261218000000_club_mfa.sql`).
2. *La contraseña sola bastaba para el panel.* Ahora el servidor exige el segundo factor a quien lo inscribe, y se puede exigir a todos.

**Riesgos que quedan (decisión de Lusitana)**
- **Un cajero deshonesto puede sumar sellos** a una tarjeta amiga. El sistema lo deja registrado (quién, cuándo, comprobante) y todo se puede anular, pero no lo impide. Mitigaciones posibles, aún no implementadas: tope de sellos por tarjeta y día, aviso al administrador, informe diario. Ver `PREGUNTAS-LUSITANA.md`.
- **El comprobante no se contrasta con la caja.** El sistema evita que un comprobante se use en dos tarjetas, pero no sabe si el comprobante existe. Eso exige conectar con el sistema de ventas.
- **Altas anónimas sin límite propio.** Sin CAPTCHA, un script puede crear sesiones anónimas (cada una, hasta 3 tarjetas). Supabase aplica límites por IP, pero conviene activar el CAPTCHA.
- **El alta revela si un teléfono ya tiene tarjeta** (`PHONE_EXISTS`). Es necesario para guiar la recuperación; se acepta.
- **Bloqueo por intentos:** quien conozca un teléfono puede gastar los 5 intentos de un código vigente. El personal emite otro. No da acceso a nadie.
- **El panel necesita internet.** No hay modo sin conexión; ver el plan de contingencia en las preguntas.
- **El personal ve nombre y teléfono de todos los clientes.** Es necesario para buscar. Por eso cada cuenta es personal y se da de baja al salir alguien.

**Comprobar en vivo (no se puede probar sin los servicios reales)**
- Supabase → *Project Settings → API → Exposed schemas*: debe ser **solo `public`**. Si alguien añadiera `club`, las tablas seguirían cerradas por permisos, pero no debe exponerse.
- Que Supabase acepte `aal` y los factores TOTP como en las pruebas (la pasarela de pruebas imita GoTrue).
- Que Turnstile entregue el token y Supabase lo valide.

### Permisos predeterminados de las funciones nuevas (problema conocido y cómo se evita)
- **Qué pasa:** en Postgres toda función nueva nace ejecutable por `PUBLIC`; en el esquema `public` de Supabase además por `anon` y `authenticated`. Comprobado en el proyecto real el 2026-12-18: una función de prueba creada en `club` nació ejecutable por los tres y dejó de serlo tras un `revoke`.
- **Por qué no basta el `alter default privileges` de la migración 2:** un permiso por defecto *de un esquema* solo puede añadir, no quitar, a los permisos por defecto globales. Esa última línea de `20261218000000_club_mfa.sql` no tiene efecto. No se editó la migración tras aplicarla, para que el repositorio coincida con el historial del proyecto. Las funciones que ya existen sí quedaron cerradas por el `revoke all on all functions`.
- **Qué hacer con funciones futuras (3 cosas):**
  1. Seguir `supabase/plantilla-migracion.sql`: cada función o tabla nueva lleva su `revoke` explícito en la misma migración.
  2. Ejecutar `supabase/checks/club_permisos.sql` en el proyecto después de cada migración. Solo lee; sin filas = en orden. Hoy devuelve 0 problemas.
  3. `test/db/security.test.mjs` aplica todas las migraciones y ejecuta esa misma comprobación: una migración que olvide el `revoke` hace fallar la prueba antes de llegar al proyecto.
- **Lo que no se hizo a propósito:** un cambio *global* (`alter default privileges for role postgres revoke execute on functions from public`) cerraría todo por defecto, pero también cambiaría el comportamiento de las funciones del catálogo y de Supabase. No se toca sin autorización expresa.
- **Alertas del asesor de Supabase que no son del Club:** `catalogo_es_admin` (ejecutable por visitantes, es parte del catálogo), `catalogo_toca` (sin `search_path` fijo) y políticas de `catalogo_*` y de las fotos que ahora también alcanzan a sesiones anónimas. Todas están condicionadas a ser administrador del catálogo; las anoto para quien mantiene el catálogo y no se modificaron.

## 3. Qué activar a mano (orden recomendado)

Todo esto se hace en los paneles; yo no puedo hacerlo desde aquí ni contrato nada.

### A. CAPTCHA (Cloudflare Turnstile) — gratis
1. Cloudflare → **Turnstile → Add widget**. Nombre «Club Lusitana». Dominios: el del Club (hoy `club-lusitana.franduartedesousa.workers.dev`; añade el definitivo cuando exista). Modo *Managed*.
2. Copia la **clave de sitio** (empieza por `0x4…`, es pública) y la **clave secreta** (no la pegues en ningún chat ni archivo).
3. Reconstruye la web con la clave de sitio y súbela:
   `node club/tools/build-site.mjs --url https://asnzoseboxzazxsutrad.supabase.co --key <publishable> --captcha-site-key <clave de sitio>`
4. Comprueba que el alta y la entrada del personal siguen funcionando.
5. **Solo entonces** Supabase → *Authentication → Attack Protection → Enable CAPTCHA protection* → proveedor Turnstile → pega la **clave secreta**.
   Si lo activas antes de subir la web nueva, la web actual dejará de poder dar de alta (no manda token).

### B. Segundo factor (MFA) del personal
1. Supabase → *Authentication → Sign In / Providers → Multi-Factor*: **TOTP** activado (inscribir y verificar).
2. Aplicar la migración 2 (`20261218000000_club_mfa.sql`) al proyecto. Es segura aunque nadie haya inscrito factor todavía (todo sigue como hoy). **Necesita tu autorización.**
3. Subir la web nueva (trae la pestaña **Seguridad**).
4. Cada persona del personal: Panel → **Seguridad → Activar verificación en dos pasos**, escanea el QR con Google/Microsoft Authenticator o 1Password y escribe el código.
5. Cuando todos lo hayan hecho (el administrador primero), **opcional pero recomendado**, exigirlo a todos desde el SQL Editor:
   `update club.config set mfa_required = true;`
   Para volver atrás: `update club.config set mfa_required = false;`
6. **Teléfono perdido:** el administrador de Supabase quita el factor de esa persona (Authentication → Users → la persona → *Remove MFA factors*, o por SQL: `delete from auth.mfa_factors where user_id = '<id>';`). Si se pierde el del único administrador, se hace igual con el acceso de propietario del proyecto: **conserva ese acceso en un gestor de contraseñas**.

### C. Contraseñas y cuentas
- *Authentication → Sign In / Providers → Email*: **Confirm email** activado; longitud mínima **12** (Policies de contraseña). La protección contra contraseñas filtradas puede exigir un plan de pago: **comprobar en vivo**.
- Una cuenta por persona; nada de cuenta compartida «caja». Alta con *Users → Add user* + *Auto Confirm User*, y luego `select club.add_staff('correo', 'Nombre', 'staff');`. Baja: `select club.deactivate_staff('correo');`
- Las contraseñas las escribe cada persona en el panel de Supabase, nunca por chat.

### C2. Orden recomendado para producción (resumen)
1. Plan de pago de Supabase y comprobar copias de seguridad (D).
2. Cuentas del personal, una por persona, contraseña de 12+ caracteres (C).
3. Subdominio definitivo y Site URL (`docs/DOMINIO-SUBDOMINIO.md`).
4. Segundo factor: el administrador primero; después, opcionalmente, `mfa_required = true` (B). **No lo actives hasta que el administrador haya inscrito su factor y tenga guardado el acceso de propietario de Supabase.**
5. CAPTCHA: primero subir la web con la clave de sitio y solo después activarlo en Supabase (A).
6. Avisos del asesor de Supabase: repetir la revisión y comparar con la sección 2.
7. Referencias reales de empacaduras y limpieza de las tarjetas de prueba.
8. Prueba con dos teléfonos físicos (`docs/PRUEBA-DOS-TELEFONOS.md`) y, solo entonces, el QR definitivo.

### D. Resto antes de abrir al público
- Plan de pago de Supabase (copias de seguridad y sin pausa por inactividad). **Confirma el precio vigente en supabase.com/pricing; yo no he visto ni confirmado ningún cargo.**
- Site URL = la dirección pública definitiva.
- Revisar y completar el aviso de privacidad (`js/privacidad.js`).
- Borrar con la cuenta de administrador las tarjetas de prueba y restaurar metas (10 y 5) tras las pruebas.

## Referencias de empacadura y café: migración 3 (`20261219000000_club_next_visit.sql`)

- **Qué ve el cliente.** La tarjeta que devuelve el servidor al cliente (`club_get_card`, `club_my_cards`, `club_signup`, `club_recover`) ya no lleva `giftRef` ni `giftLabel`. Conserva `giftQty` (cuántas empacaduras recibió) y las fechas. El personal sigue viendo la referencia en la tarjeta y en Ajustes, y `club_get_config` no le da las referencias a nadie que no sea personal. Se probó contra el servidor real y en `test/db/db.test.mjs`.
- **Café de Habituales.** El décimo sello lo desbloquea; el servidor rechaza con `SAME_VISIT` entregarlo el mismo día natural (hora de Caracas). El interruptor `habituales_same_day_redeem` solo lo cambia el administrador (`club_save_config`). La visita del canje se gasta en él: no suma sello al ciclo siguiente.
- **Comprobante del canje.** Se valida antes de mirar los sellos y se reserva con el resto de comprobantes: repetirlo no entrega otro premio ni suma sello (`DUPLICATE_TICKET`; `TICKET_OTHER_CARD` si lo tiene otra tarjeta).
- **Reversión y copia:** `supabase/rollback/BACKUP-antes-de-next-visit.md`.

## Mecánicos sin acceso: el servidor no envía nada al cliente — migración 4 (`20261220000000_club_hide_mechanic.sql`)

- **Qué pasaba.** La pestaña Mecánicos se ocultaba en la pantalla, pero el servidor seguía enviando al teléfono del cliente su historial de Mecánicos y la fecha de activación aunque el acceso estuviera retirado (eran datos suyos y de nadie más, pero se veían en la respuesta de red).
- **Qué hace ahora.** Mientras `mechanic_active` sea falso, la tarjeta que recibe el cliente (`club_get_card`, `club_my_cards`, `club_signup`, `club_recover`) solo trae `mechanic: {"active": false}` y los movimientos de Habituales. Nada se borra: los sellos, los movimientos y los comprobantes siguen en la base. Al reactivar al mecánico, la tarjeta vuelve a incluirlos y el progreso reaparece idéntico.
- **Personal.** `club_get_card`, `club_find_customers` y `club_recent_events` no cambian: historial completo, también el de un mecánico desactivado.
- **Escritura.** Sin cambios: el personal no puede sumar ni canjear en Mecánicos a un cliente sin acceso (`NO_ACCESS`) y un cliente no puede registrarse nada (`NOT_STAFF`).
- **Fuera de alcance.** `club_get_config` es público y lleva las metas y el regalo de ambos clubes (el registro los explica a cualquiera); no son datos de ningún cliente.
- **Pruebas:** `test/db/db.test.mjs` (dos pruebas nuevas), `test/db/rollback.test.mjs` (reversión y reaplicación), `test/e2e-api.cjs` paso 6a.
- **Reversión y copia:** `supabase/rollback/BACKUP-antes-de-hide-mechanic.md`. La web desplegada (Worker versión 8) funciona igual con o sin esta migración, así que no hay que redesplegar.

## Café en la undécima compra, también el mismo día — migración 5 (`20261221000000_club_same_day_redeem.sql`)

- **Regla.** El décimo sello desbloquea el café; la undécima compra lo entrega, aunque sea el mismo día, siempre que traiga un comprobante distinto y válido. Esa compra se gasta en el café: la tarjeta vuelve a cero y no suma sello al ciclo siguiente.
- **Comprobante obligatorio para el café.** Aunque en las compras normales de Habituales el comprobante sea opcional (o esté apagado), el canje del café lo exige siempre (`TICKET_REQUIRED`), y la serie o caja si Lusitana la usa. Se valida y se reserva igual que los demás: si ya está en esta tarjeta, `DUPLICATE_TICKET`; si está en otra, `TICKET_OTHER_CARD`; reintentos con el mismo identificador de acción no duplican nada. Dos cajas a la vez: solo un café por tarjeta y un comprobante solo vale en una.
- **Límite que conviene conocer.** El comprobante del décimo sello solo distingue esa compra de la undécima si el sello se registró con comprobante. Si Lusitana deja los comprobantes de Habituales como «opcionales» y no los escribe, el café exige uno, pero no puede comprobar que sea de otra compra distinta a la del sello. Por eso va en la hoja de preguntas pedirlos siempre.
- **Interruptor.** `habituales_same_day_redeem` pasa a «verdadero» por defecto y en la fila actual; el administrador puede volver a exigir otro día natural en Ajustes (entonces vuelve `SAME_VISIT`).
- **Reversión y copia:** `supabase/rollback/BACKUP-antes-de-same-day-redeem.md`. La web anterior (Worker versión 8) funciona con la base nueva: solo vería rechazos por comprobante si intenta entregar el café sin él.

### Aplicada en el proyecto real (2026-12-19)
- Migración 5 aplicada y verificada: la función `club_add_event` coincide con la esperada (`4276f7f7…`), los permisos no cambiaron y ninguna función interna queda abierta a visitantes.
- Ajustes vivos: comprobante obligatorio en ambos clubes, metas 10 y 5, café el mismo día permitido, MFA obligatorio apagado.
- Prueba funcional dentro de una transacción deshecha: comprobante ausente (`TICKET_REQUIRED`), comprobante en otra tarjeta (`TICKET_OTHER_CARD`), repetido (`DUPLICATE_TICKET`), café con el comprobante del décimo sello (`DUPLICATE_TICKET`), café sin comprobante (`TICKET_REQUIRED`), café el mismo día con comprobante distinto (entregado, tarjeta a cero, la compra no suma), segundo café (`NOT_READY`), reintento con el mismo identificador (sin duplicar), canje de Mecánicos con referencia, un cliente intentando sumarse un sello (`NOT_STAFF`) y respuestas al cliente sin referencias. No quedó ningún dato: mismas 2 tarjetas, 9 movimientos y 7 comprobantes.
