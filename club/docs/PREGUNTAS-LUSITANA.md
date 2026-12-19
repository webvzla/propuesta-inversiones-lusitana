# Club de Talleres Lusitana · preguntas y decisiones para Lusitana

Para presentar al cliente. Cada pregunta trae una **propuesta** para que solo tengan que decir «sí» o corregirla. Las marcadas ⛔ **bloquean el lanzamiento**.

## 1. Lo que ya funciona (para enseñarlo)
- Un QR fijo abre la página del Club. El cliente obtiene su tarjeta en el teléfono, sin instalar nada.
- **Clientes Habituales:** cada visita con compra suma un sello; con 10, café gratis desbloqueado: se entrega en la undécima compra (aunque sea el mismo día) con un comprobante distinto y válido, que no suma sello; queda pendiente hasta que se entregue.
- **Club Mecánicos:** solo para mecánicos que el personal activa; cada compra de repuestos de máquinas de café o rebanadoras suma un sello; con 5 sellos, «en tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro»; la sexta compra válida es el canje y empieza un ciclo nuevo en cero.
- El personal suma sellos y entrega premios desde su teléfono, con cuenta personal. Un mismo comprobante no puede usarse en dos tarjetas. Un doble toque no duplica nada.
- Si el cliente cambia de teléfono, recupera su tarjeta con su número y un código que le envía el personal.

## 2. Premios y reglas
| # | Pregunta | Propuesta |
|---|---|---|
| 2.1 ⛔ | **Referencias exactas de las empacaduras** que se pueden regalar (código y descripción). ¿Las elige el mecánico o la tienda? | Cargarlas en Ajustes; el personal elige de la lista al entregar. |
| 2.2 | ¿Son siempre **5** empacaduras? ¿Del mismo tipo o variadas? | 5, de la lista autorizada. |
| 2.3 | ¿Qué cuenta como **«repuestos de máquinas de café o rebanadoras»**? ¿Hay un monto mínimo? | Cualquier repuesto de esas máquinas; sin monto mínimo al inicio. |
| 2.4 | **Compras mínimas en Habituales.** Una chuchería de poco valor, ¿suma sello? | Decidir un monto mínimo y que el personal lo aplique (el sistema no valida montos). |
| 2.5 | **Tope por día:** ¿máximo un sello por cliente por día? | Sí, 1 por día en Habituales. *(Hoy solo avisa si se repite en menos de 2 minutos; el tope exige un cambio pequeño.)* |
| 2.6 | ¿Los sellos o el premio **vencen**? | No vencen al inicio. |
| 2.7 | El **café gratis**, ¿se entrega en la compra siguiente o en el momento del décimo sello? | Decidido: el décimo sello lo desbloquea y la **undécima compra** lo canjea, **también el mismo día**, con un **comprobante distinto y válido** (siempre obligatorio para el café). Hay un interruptor en Ajustes por si Lusitana prefiere exigir otro día. **Pregunta pendiente:** como en Habituales el comprobante es opcional en las compras normales, el café solo queda protegido si se registran también los comprobantes de los sellos; ¿lo piden siempre? |
| 2.8 | Descuentos habituales y café de cortesía de mecánicos | Se siguen manejando aparte, fuera del sistema. |
| 2.9 | ¿Quién **autoriza** a un mecánico? ¿Con qué criterio (taller conocido, compra mínima)? | Una persona designada; el personal activa la tarjeta en el mostrador. |

## 3. Comprobantes
| # | Pregunta | Propuesta |
|---|---|---|
| 3.1 ⛔ | ¿Qué papel entrega Lusitana en una compra? (factura, nota de entrega, ticket, nada en las pequeñas) | El que sea, con número. Mecánicos lo exige. |
| 3.2 | ¿Los números se repiten entre **series o cajas**? | Si sí, activar «series o cajas» en Ajustes. |
| 3.3 | Compras pequeñas sin papel: ¿se puede sumar sello **sin comprobante** en Habituales? | Sí, opcional; Lusitana decide si pasa a obligatorio. |
| 3.4 | ¿Una factura puede pagar a **varios** clientes? | Un comprobante = una tarjeta. Si hay excepciones, que decida el administrador. |

## 4. Personal y operación
| # | Pregunta | Propuesta |
|---|---|---|
| 4.1 ⛔ | **Quiénes atienden** el mostrador y cuál es el administrador. Correo de cada uno. | Una cuenta por persona, nunca compartida. |
| 4.2 | Todas las cuentas con **verificación en dos pasos** (app en el teléfono) | Sí, al menos el administrador. |
| 4.3 | ¿Quién **envía los códigos de recuperación** por WhatsApp? | El personal desde el panel (el sistema no envía mensajes solo). |
| 4.4 | **Sin internet en el local:** ¿qué hacen? | Anotar en papel y registrar después. *(El panel necesita conexión; no hay modo sin red.)* |
| 4.5 | ¿Qué hacer si un cajero registra sellos de más? | Anular y revisar el historial; decidir si se avisa al administrador. |
| 4.6 | ¿Quieren **informes** (clientes nuevos, sellos por semana, premios entregados)? | No incluido hoy. Se puede añadir una exportación a Excel. |

## 5. Datos y privacidad
| # | Pregunta | Propuesta |
|---|---|---|
| 5.1 ⛔ | **Razón social y RIF** para el aviso de privacidad. | Completarlos en `js/privacidad.js`. |
| 5.2 ⛔ | **Cuánto tiempo** guardamos los datos de quien deja de venir. | 24 meses desde su última compra. |
| 5.3 | ¿Quién atiende los pedidos de **borrado** de datos? | El administrador, desde el panel («Borrar esta tarjeta»). |
| 5.4 | ¿Pensáis usar el teléfono para **promociones**? | Solo si el cliente lo acepta aparte; hoy solo se usa para su tarjeta y recuperarla. |
| 5.5 | Revisión del aviso por un **asesor legal**. | Recomendable antes del lanzamiento. El texto actual es un borrador. |

## 6. Dirección, cartel y marca
| # | Pregunta | Propuesta |
|---|---|---|
| 6.1 ⛔ | **Dirección pública definitiva** (dominio). Hoy es una dirección de prueba. | Un dominio propio, por ejemplo `club.<dominio de Lusitana>`. **Hay que comprarlo; yo no compro dominios.** |
| 6.2 | **Cartel** del mostrador: tamaño y dónde va. Texto: «Escanea y únete al Club de Talleres Lusitana». | Se genera cuando la dirección sea definitiva y la prueba con teléfonos haya pasado. |
| 6.3 | ¿Mantienen el nombre «Club de Talleres Lusitana» o cambia? | Se cambia en un solo sitio. |
| 6.4 | Enlace discreto desde la web principal | Opcional, después. No toca el catálogo ni la máquina 3D. |

## 7. Costes y dueño (a confirmar con precios vigentes)
| # | Pregunta | Nota |
|---|---|---|
| 7.1 | Plan de pago de **Supabase** (copias de seguridad, sin pausa por inactividad) | Recomendado para uso real. Confirmar el precio actual en supabase.com/pricing. |
| 7.2 | **Cloudflare** (Worker/Pages, Turnstile) | El uso previsto cabe en los planes gratuitos; confirmar. |
| 7.3 | **Dominio** | Coste anual del registrador elegido. |
| 7.4 | ¿A **nombre de quién** quedan las cuentas de Supabase, Cloudflare, el dominio y el repositorio? | Del negocio, no de una persona. Hoy están a nombre de quien montó la prueba. |
| 7.5 | **Apple Wallet / Google Wallet** (guardar la tarjeta en el teléfono) | Fase 2, opcional. Necesita cuenta de Apple Developer (de pago, anual) y cuenta de emisor de Google. Ver `WALLET.md`. |
| 7.6 | Envío **automático** del código por WhatsApp | Necesita una cuenta de WhatsApp Business con API (de pago por mensaje). Hoy lo hace una persona. |

## 8. Qué necesitamos de Lusitana para lanzar
1. Referencias de empacaduras (2.1).
2. Cómo son sus comprobantes y si hay series o cajas (3.1, 3.2).
3. Lista de personal con correos y un administrador (4.1).
4. Razón social, RIF y plazo de conservación (5.1, 5.2).
5. Dirección pública definitiva (6.1) y decisión de planes (7).
6. Prueba con teléfonos reales superada (`PRUEBA-DOS-TELEFONOS.md`).
7. Después: QR definitivo y cartel.
