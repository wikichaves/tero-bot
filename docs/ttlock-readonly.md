# TTLock: consulta y simulación de acceso de Casa Bosque

## Estado y alcance

Código preparado para revisión; **no conectado a una ruta, cron, interfaz, sincronización de reservas ni despliegue de producción**. El cliente solo consulta TTLock. El planner calcula una propuesta de vigencia; no genera ni programa un PIN. `eligible: true` significa únicamente que los datos permiten simular, nunca que se puede entregar un acceso. `readyForGuest` permanece siempre en `false`.

No se modifica la integración Tuya existente. No se cambian esquemas, reservas, permisos, ajustes de cerraduras ni mensajes. No hay dependencias nuevas.

### Modalidad actual: bajo pedido

La operación TTLock se mantiene **on demand**, por pedido explícito del operador. No conectar estas funciones a reservas, cron ni envío automático; no establecer horarios predeterminados mientras el operador los evalúa. El planner sigue siendo una simulación opcional: cada pedido que necesite una vigencia debe aportar sus horarios explícitos o datos verificados de la reserva, y rechazar datos faltantes. Bajo pedido no significa acceso permanente ni autoriza crear PINs o abrir cerraduras. Publicar este código para revisión no activa una interfaz operativa ni un despliegue.

## Mapeo explícito

Los dos módulos son del **portón común**, no de las puertas de cada casa:

- Afuera: `37473398`.
- Adentro: `37472930`.

Únicamente se aceptan estas propiedades verificadas en tero.bot:

- Casa Bosque 1: `f0b44a3d-f305-4245-b3fb-d0f51a27d626`.
- Casa Bosque 2: `34fce1d1-77d9-4d56-855c-5974ae850e6d`.
- Casa Bosque 3: `6ce9b39c-e971-43f0-890c-73c64968b074`.
- Casa Bosque 4: `3be4b8e8-eefb-4832-9aa1-9e0f769dd947`.

Una propiedad desconocida o un módulo fuera de esta lista se rechazan. Mantener este mapeo explícito al revisar la integración; no inferir permisos a partir de nombres parecidos.

## Cliente de consulta

Importar `createTTLockReadClient` desde `src/lib/ttlock/index.ts` en código de servidor. Este punto de entrada usa `server-only`; `readonly.ts` es el núcleo interno inyectable para pruebas y también rechaza ejecución en navegador.

La superficie pública contiene solamente:

- `listAuthorizedLocks()`: POST `/v3/key/list`, con paginación completa y salida filtrada a los dos módulos. La cuenta tiene llaves con permiso de administrador autorizado; una lista `/v3/lock/list` vacía no implica ausencia de acceso.
- `lockDetail(lockId)`: POST `/v3/lock/detail` para un ID permitido y respuesta que coincida exactamente con ese ID.
- `gatewaysByLock(lockId)`: POST `/v3/gateway/listByLock`, devuelve metadatos proyectados y `physicalConnectivityVerified: false`.

Host fijo `https://euapi.ttlock.com`. Credenciales y fecha viajan en formulario POST, nunca en URL. Se rechazan redirecciones y caché; el plazo por petición incluye lectura del cuerpo. No existe método genérico de petición ni endpoints OAuth, passcode, apertura o ajustes en este cliente. No agregar `/v3/keyboardPwd/get`: pese al nombre, **genera un código y no es una lectura**.

HTTP distinto de 200, JSON inválido, `errcode` no numérico o distinto de cero y paginación incompleta fallan sin devolver resultados parciales. Éxitos sin `errcode` son válidos según las respuestas documentadas. Los errores solo exponen una categoría estática y, cuando corresponde, un código numérico del proveedor; nunca cuerpo, `errmsg`, error de transporte original ni secretos.

Cada endpoint usa proyección positiva de campos escalares con tipos y longitudes comprobados. No se retorna ni registra `lockData`, `noKeyPwd`, claves, contraseñas, PINs, tokens o campos nuevos desconocidos. Tampoco se pasa un objeto anidado escondido dentro de un campo permitido.

### Credenciales y futura activación

El adaptador de servidor espera exclusivamente `TTLOCK_CLIENT_ID` y `TTLOCK_ACCESS_TOKEN`. **No fueron provisionados en producción en esta preparación**. No usar `NEXT_PUBLIC_*`, argumentos de shell, URL, archivos versionados ni logs. El consumidor debe leerlos desde el almacén de secretos aprobado en el entorno de despliegue. La contraseña de la app, client secret y refresh token no son necesarios para estas consultas y deben permanecer fuera de este cliente.

La renovación del access token no está implementada: antes de activar consultas en producción, definir un consumidor separado de renovación, almacenamiento protegido y manejo de expiración. Ante fallo de autenticación, detener consultas y mostrar estado no verificado; no reintentar mediante otra cuenta o región ni sustituir credenciales.

Si se incorpora una ruta o acción, usar la autorización admin existente del repositorio y limitar la consulta a estas propiedades/módulos antes de llamar al cliente. No exponer el core por una ruta pública, roles agency/owner no autorizados, RPC sin control o componentes cliente. Añadir pruebas de autorización en ese momento. No hay rutas nuevas en este cambio.

## Simulación de reservas

`previewReservationAccess(row, schedule?)` es pura: no accede a DB, red, llavero ni reloj actual. Consume únicamente filas verificadas de `public.reservations` con:

- `id`, `property_id`: UUID válidos y propiedad permitida.
- `check_in`, `check_out`: fechas reales `YYYY-MM-DD`, salida posterior a entrada.
- `status`: `confirmed` o `altered`; canceladas y estados desconocidos se rechazan.
- `source`: `airbnb`, `booking` o `manual`.
- `check_in_time`, `check_out_time`: `HH:mm` válidos, opcionales/nulos.

No alimentar el planner con `availability_blocks` ni `availability_imports`: son dominios de disponibilidad y pueden contener bloqueos del propietario o iCal, no reservas con este contrato. Sus filas `start_date`/`end_date` y wrappers `kind: block` no pasan la validación. Una reserva real importada de Airbnb sí puede ser válida después de normalizarse y verificarse como reserva; no convertir eventos bloqueados en reservas para hacerlos pasar.

Los horarios específicos de una reserva tienen prioridad sobre una política explícita `{ checkIn, checkOut }`. Si falta algún horario y no hay política verificada, se devuelve `SCHEDULE_NOT_CONFIGURED`. **No se aprobaron horarios operativos en esta preparación**: 15:00/11:00 y otros valores de las pruebas son datos sintéticos, no una política de Casa Bosque. No copiar los horarios de la integración Tuya: no son una aprobación para TTLock.

La zona es `America/Montevideo` mediante IANA, independientemente de la zona del servidor. La salida expresa `[startAt, endAtExclusive)` en UTC. Un hash determinista incluye reserva, propiedad, ventana y ambos módulos; cambia al cambiar la vigencia. Esta identidad sirve para revisión, **no implementa idempotencia de escritura ni controla códigos existentes**.

La propuesta contiene los dos módulos con estado `not_programmed`, intención `requiresSameCodeOnBothModules: true`, `readyForGuest: false` y capacidades de apertura, generación, programación y envío en `false`. No incluye datos personales del huésped, PIN ni campos arbitrarios de origen. El mismo PIN en ambos módulos sigue siendo una intención pendiente de prueba física, no una capacidad demostrada.

## Evidencia y validación

Inspección independiente de solo lectura del 10-dic-2026 22:29 (Montevideo):

- Ambos módulos reportaron `keyboardPwdVersion: 4`, modelo `SN604-ZSHW-L5_PV53`, hardware `1.5`, firmware `6.7.24.261115`.
- Batería reportada: Afuera 90%, Adentro 85%.
- `gateway/listByLock`: lista vacía para ambos.

Son metadatos cloud de esa consulta, no una prueba física, de conexión actual, de alcance Bluetooth ni de salida segura. `remoteEnable: 1` y permisos de administrador tampoco demuestran gateway conectado. La inspección live se hizo con un consumidor de diagnóstico independiente; las pruebas del nuevo cliente usan HTTP simulado sin credenciales reales. La integración completa tero.bot→TTLock y el despliegue no se probaron.

Comandos locales, usando las dependencias instaladas del proyecto:

```sh
node_modules/.bin/tsx --test tests/ttlock-readonly.test.ts
npm run lint
node_modules/.bin/tsc --noEmit --incremental false
```

El typecheck general necesita `src/lib/landing/stats.generated.json`, artefacto existente y gitignored del prebuild. Para esta revisión se reutilizó el archivo del checkout local ya instalado, sin llamar a DB, regenerar estadísticas públicas ni ejecutar un build/deploy. No versionar ese artefacto.

La batería cubre el contrato HTTP y de permisos por ID, redacción, timeout del fetch y del cuerpo, paginación, metadatos de gateway, esquema real de reservas, cancelaciones/bloqueos, horarios ausentes o inválidos, zona horaria y las dos mitades del portón. No se simula una DB ni se ejecutan mutaciones.

## Pendientes antes de activar accesos

1. Revisar y aprobar la publicación/despliegue; provisionar secretos de servidor y su renovación. Mantener la primera activación en consulta. No existe envío automático en este código.
2. Mantener la modalidad bajo pedido. Para una futura simulación puntual, confirmar la vigencia explícita y verificar la reserva real por ruta admin antes de cualquier prueba de escritura. La política general de check-in/check-out, excepciones y tratamiento automático de reservas/cambios queda diferida; no bloquear consultas por no haberla definido ni inventarla.
3. Instalar el G2 en Wi-Fi de 2,4 GHz, cerca del portón. Vincular con la cuenta correcta y verificar que ambos módulos aparecen asociados con señal/actualización reciente. La asociación cloud no sustituye la prueba física.
4. Con autorización específica, persona presente y llave física a mano, probar un PIN temporal común: entrada, salida, inicio y vencimiento en ambos módulos. Coordinar salida de emergencia con instalador: hoy ambos lados requieren PIN/huella, por lo que no se debe depender únicamente del software.
5. Antes de automatizar, diseñar persistencia protegida y reconciliación de programación parcial, cancelación, modificación de fechas, expiración y revocación. Si solo una mitad acepta el código, **nunca marcar listo ni entregar al huésped**. Reportar parcial y resolverlo con autorización; no asumir una escritura atómica entre los dos módulos.
6. Recién después de las verificaciones y autorización operativa, implementar generación/programación y envío. No usar el planner como permiso para ejecutar ninguna de esas acciones.

## Referencias oficiales

- https://euopen.ttlock.com/doc/api/v3/key/list
- https://euopen.ttlock.com/doc/api/v3/lock/detail
- https://euopen.ttlock.com/doc/api/v3/gateway/listByLock
- https://euopen.ttlock.com/document-pages/en/cloud/passcode/add (solo documentación; no llamado)

Se eligió un cliente REST mínimo con fetch nativo después de revisar SDKs móviles y wrappers comunitarios: para estas tres consultas, evitar una dependencia con acciones de cerradura reduce la superficie y permite comprobar una allowlist explícita.
