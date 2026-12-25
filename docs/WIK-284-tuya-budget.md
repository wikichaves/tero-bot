# WIK-284 · Consumo y piloto local

## Despliegue y medición

Aplicar únicamente la sección `Tuya monthly API meter` de schema.sql tras revisión. La tabla de avisos del PR 264 debe existir. El contador empieza desde el despliegue y usa meses UTC. Configurar `TUYA_MONTHLY_API_LIMIT` con el presupuesto de llamadas del proyecto. El valor inicial es 26000. En Administración → Tuya se muestran las consultas de Tero, incluidas autenticación, paginación y errores. Los rechazos explícitos por cuota se cuentan aparte. La estimación no incluye mensajes, llamadas externas ni escrituras que fallen en Supabase. Comparar con el panel oficial al cambiar de plan o período.

Cada diez minutos, después del control de suministro, se comprueba el mayor umbral alcanzado (70, 85 o 95 %). Cada nivel tiene una clave mensual compartida. Si Telegram rechaza el envío, el proceso libera la clave. El presupuesto nunca bloquea una alerta eléctrica. Las lecturas completas de la ronda en punto alimentan el registro horario. Tres minutos después se consultan los equipos pendientes. La cronología comparativa utiliza el archivo persistido y puede tener demora.

## Archivo reducido por equipo

El modo normal continúa con el historial completo. Para habilitar el modo reducido usar en Vercel `TUYA_COMPACT_ARCHIVE_IDS` con los UUID internos de property_devices separados por comas. Retirar un ID para volver al modo completo. No incluir identificadores en el repositorio.

Validar primero cuando vuelva la cuota. Comparar una ventana de veinte minutos ya archivada con las dos consultas de archiveQueries(true) para el mismo equipo y las mismas marcas temporales. Paginar hasta el final. Verificar que coincidan marcas, códigos y valores de las mediciones, fallas, relé y eventos operativos. Confirmar que Tuya acepte la lista de códigos del modelo y que el total de páginas disminuya. Si falta alguna medición o aparecen errores, mantener el modo completo.

El archivo reducido agrupa veinte minutos, consulta una ventana completa por hora y en las demás separa mediciones de operaciones. Conserva las órdenes de configuración. Puede omitir cambios locales breves en alarm_set_1 y alarm_set_2 entre ventanas completas. El control de fallas sigue cada diez minutos con su propia consulta. Si una ventana falla, no avanzar el cursor. Vigilar atraso y número de páginas tras recuperar la cuota.

## Piloto local de solo lectura

1. Empezar con un breaker de Casa Bosque. Confirmar si es WiFi directo o subdispositivo, modelo, versión de protocolo y que sea accesible desde la red elegida. Verificar las redes de Merced y 14 de Julio por separado.
2. Usar un equipo siempre encendido, por ejemplo un mini PC existente o Raspberry Pi con Ethernet y reloj sincronizado. Reservar IP por DHCP. Una instalación puede cubrir las cuatro casas si alcanza sus equipos. No abrir puertos a Internet.
3. Obtener el ID, IP y local_key del equipo por la cuenta autorizada de Tuya. Guardar la clave solo en el receptor con permisos restringidos. Renovarla tras volver a emparejar. No subir archivos del asistente de configuración. Referencia [TinyTuya](https://github.com/jasonacox/tinytuya).
4. Probar únicamente status() con el protocolo confirmado. Registrar qué puntos devuelve y compararlos con Smart Life y el archivo en el mismo instante. Validar escala de tensión, potencia, corriente, fuga y máscara de fallas. Comprobar si reporta cambios espontáneos sin escribir ajustes ni accionar relés. La consulta de estado por sí sola puede perder microcortes.
5. Para una segunda etapa, guardar eventos localmente con hora y secuencia, enviar por HTTPS saliente con credencial por sede y reintentos idempotentes, y avisar si falta el latido. No instalar credenciales administrativas de Supabase en el receptor. Mantener nube en paralelo y comparar cobertura, duplicados y huecos al menos 48 horas antes de reemplazar consultas. Una UPS para receptor, router y punto de acceso permite seguir registrando durante un corte.

## Verificación del filtro

Con cuota disponible y variables de servidor configuradas, indicar el UUID interno de un breaker mediante CHECK_BREAKER_ID. Ejecutar desde la raíz con Node 24.

```sh
NODE_PATH=./node_modules/next/dist/compiled node --conditions=react-server --env-file=.env.local --import tsx scripts/check-tuya-filter.ts
```

El verificador compara dos lecturas de los mismos veinte minutos ya cerrados. Puede consumir hasta 16 consultas de historial además de la autenticación. Solo muestra cantidades. Repetir con una ventana que tenga eventos si operations es cero. Un resultado favorable en un equipo no acredita compatibilidad con otros modelos. El script no activa el filtro.

## Validación automática tras agotar cuota

Reaplicar la sección idempotente `Tuya monthly API meter` antes de publicar. Conserva los conteos y agrega la hora de la última respuesta y una tabla privada para la verificación. El proceso consulta Supabase cada diez minutos. Requiere el incidente de cuota de los breakers y una respuesta de historial o fallas exitosa posterior, de los últimos quince minutos, sin rechazo de cuota posterior de esas categorías. Autenticar no alcanza.

Avisa al chat de administración al comenzar y envía un resumen al terminar. Guarda los identificadores de ambos mensajes. Un envío rechazado se vuelve a intentar. Un fallo entre la entrega y el guardado del identificador podría duplicar el aviso. Procesa un equipo por ronda. Si faltan mediciones, eventos o la consulta queda incompleta, admite una segunda ventana después de recorrer los otros equipos. Tope por incidente para seis equipos de 192 consultas de historial, más autenticación. No habilita filtros ni envía comandos. La comparación excluye los dos ajustes periódicos y conserva la multiplicidad de las demás lecturas y eventos normalizados.
