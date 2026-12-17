// WIK-157: las URLs user-facing dentro de plantillas Meta usan
// BRAND_HOST (hardcoded "tero.bot") en vez de APP_HOST (deriv del
// env var del runtime). El contenido aprobado por Meta no debe
// depender del dominio donde corre la app — si cambiamos APP_HOST
// (preview deploys, migración, etc.) los templates aprobados quedan
// consistentes con la marca. Cambiar BRAND_HOST en `brand.ts`
// requiere re-submitir todos los templates y esperar re-approval.
import { APP_NAME, BRAND_HOST, brandedFooter } from "@/lib/brand";

/**
 * WhatsApp template definitions for Meta Business approval.
 *
 * These are NOT submitted automatically — Kapso/Meta requires submitting
 * via the dashboard (or their templates API) and waiting 1-2 days for
 * approval. Once approved, they can be referenced by `name` from
 * `sendKapsoTemplate(name, language, components)`.
 *
 * Format follows Meta's template object schema:
 * https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates
 *
 * Variables in the body use `{{N}}` placeholders that get filled at send
 * time. Each template includes an `example` block (required by Meta) so
 * the reviewer sees a representative rendered version.
 */

export type WhatsAppTemplateCategory =
  | "MARKETING"
  | "UTILITY"
  | "AUTHENTICATION";

export type WhatsAppTemplateComponent =
  | {
      type: "BODY";
      text: string;
      example?: { body_text: string[][] };
    }
  | {
      /** AUTHENTICATION-only BODY: Meta provee texto fijo, no editable.
       *  Solo configurable es `add_security_recommendation` que agrega
       *  el sufijo "For your security, don't share this code." */
      type: "BODY";
      add_security_recommendation?: boolean;
    }
  | {
      type: "HEADER";
      format: "TEXT" | "IMAGE" | "DOCUMENT" | "VIDEO";
      text?: string;
    }
  | { type: "FOOTER"; text: string }
  | {
      /** AUTHENTICATION-only FOOTER con expiration timer en lugar de texto. */
      type: "FOOTER";
      code_expiration_minutes: number;
    }
  | {
      type: "BUTTONS";
      buttons: Array<
        | { type: "QUICK_REPLY"; text: string }
        | { type: "URL"; text: string; url: string }
        | { type: "PHONE_NUMBER"; text: string; phone_number: string }
        | {
            /** AUTHENTICATION-only: botón para copiar el código al clipboard. */
            type: "OTP";
            otp_type: "COPY_CODE" | "ONE_TAP";
            text: string;
          }
      >;
    };

export type WhatsAppTemplate = {
  name: string;
  language: string;
  category: WhatsAppTemplateCategory;
  components: WhatsAppTemplateComponent[];
  /** Internal docs — not part of Meta's schema. */
  description: string;
};

/**
 * Approval-state tracking for a template, as reported by Meta after we
 * submit it through Kapso. Populated by the status-poll script — the
 * authoritative state lives at Meta and we just cache it here so other
 * parts of the code (UI, send guards) can know which templates are
 * actually usable.
 */
export type WhatsAppTemplateState = {
  /** Meta's template id (returned on creation, also used to fetch status). */
  id: string;
  /** Meta approval state. APPROVED is the only "use it" value. */
  status:
    | "PENDING"
    | "APPROVED"
    | "REJECTED"
    | "PAUSED"
    | "DISABLED";
  /** ISO timestamp of the last status fetch — staleness indicator. */
  checked_at: string;
  /** Meta's reason text when REJECTED, otherwise null. */
  rejected_reason?: string | null;
};

/**
 * Helper to fill template variables at send time.
 * Order of values must match {{1}}, {{2}}, … in the body.
 */
export function templateBodyParameters(values: string[]) {
  return {
    type: "body",
    parameters: values.map((v) => ({ type: "text", text: v })),
  };
}

// ────────────────────────────────────────────────────────────────────────
// 1. Bienvenida / código de check-in para huésped

/**
 * v7 → AUTHENTICATION category (mínima, 1 variable).
 *
 * v1-v5 en UTILITY y v6 en MARKETING: REJECTED INCORRECT_CATEGORY.
 * Meta clasifica "mensaje con código de acceso" → AUTHENTICATION.
 *
 * AUTHENTICATION tiene formato estricto:
 * - Body fijo provisto por Meta (no editable): "{{1}} is your verification code."
 *   (en español: "{{1}} es tu código de verificación")
 * - 1 sola variable (el código)
 * - Body field se omite si usamos `add_security_recommendation=true`
 * - El sender se identifica por el display name del WABA (no hace falta
 *   poner el operator name en el body)
 *
 * Trade-off: perdemos el contexto (propiedad, fecha, validez). Esos
 * datos los reciben los huéspedes en su email de confirmación de Airbnb
 * — el WhatsApp es solo para el código en tiempo real. Si después
 * preguntan, se les responde con mensaje libre.
 */
export const guestCheckinCode: WhatsAppTemplate = {
  name: "checkin_otp",
  language: "es",
  category: "AUTHENTICATION",
  description:
    "Código de acceso a la propiedad. AUTHENTICATION category con formato Meta-prescribed: body fijo provisto por Meta, footer con expiration, botón Copy Code. Variables: 1=código. El contexto (propiedad/fecha) viene por email de Airbnb.",
  components: [
    // Body: Meta provee el texto fijo, no se pasa `text`. La security
    // recommendation suma "Por tu seguridad, no compartas este código."
    { type: "BODY", add_security_recommendation: true },
    // Footer: en lugar de texto custom, AUTHENTICATION acepta una
    // ventana de expiración (minutos). Default: 720min = 12h
    // (asume que el huésped lo usa el día del check-in).
    { type: "FOOTER", code_expiration_minutes: 720 },
    // Botón: el huésped tap → copia el código al clipboard.
    {
      type: "BUTTONS",
      buttons: [
        { type: "OTP", otp_type: "COPY_CODE", text: "Copiar código" },
      ],
    },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 2. Recordatorio de check-out

export const guestCheckoutReminder: WhatsAppTemplate = {
  name: "guest_checkout_reminder_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Recordatorio enviado el día anterior al check-out con horario e instrucciones. Variables: 1=nombre, 2=fecha check-out, 3=hora check-out.",
  components: [
    {
      type: "BODY",
      text: `¡Hola {{1}}! Esperamos que estés disfrutando tu estadía.\n\nTe recordamos que el check-out es mañana {{2}} a las {{3}}.\n\nAntes de salir, te pedimos:\n- Cerrar ventanas y puertas\n- Apagar el aire o la calefacción\n- Dejar las llaves donde las encontraste\n\n¡Gracias por elegirnos! Si querés, contanos cómo fue tu estadía.\n\n— ${APP_NAME}`,
      example: {
        body_text: [["Juan", "domingo 17 de mayo", "10:00"]],
      },
    },
    { type: "FOOTER", text: APP_NAME },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 3. Asignación de tarea a personal interno

export const staffTaskAssigned: WhatsAppTemplate = {
  name: "staff_task_assigned_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Notificación a staff (mantenimiento) cuando admin/gestor le asigna una tarea desde el panel. Variables: 1=título, 2=propiedad, 3=tipo (limpieza/mantenimiento/insumos), 4=cuándo, 5=descripción.",
  components: [
    {
      type: "BODY",
      text: "Nueva tarea asignada:\n\n*{{1}}*\nPropiedad: {{2}}\nTipo: {{3}}\nCuándo: {{4}}\n\nDetalles: {{5}}\n\nConfirmá con un \"OK\" cuando puedas. Cuando termines, escribí \"LISTO\".",
      example: {
        body_text: [
          [
            "Limpieza salida huésped",
            APP_NAME,
            "limpieza",
            "viernes 15 a las 11:00",
            "Reposición de toallas, papel higiénico y café.",
          ],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Operaciones") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 4. Confirmación automática al recibir un reporte de daño/insumo

export const staffSupplyRequestReceived: WhatsAppTemplate = {
  name: "staff_supply_request_received_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Auto-respuesta al staff cuando manda un reporte (insumo faltante, daño, etc.). Confirma recepción y crea la tarea en el panel. Variables: 1=texto del reporte resumido.",
  components: [
    {
      type: "BODY",
      text: "Recibimos tu reporte:\n\n\"{{1}}\"\n\nLo registramos como tarea pendiente. Te avisamos cuando esté resuelto. ¡Gracias!",
      example: {
        body_text: [
          [`Falta papel higiénico en ${APP_NAME}`],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Operaciones") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 5. Alarma de sensor T/H (WIK-82). Notif admin/gestor cuando un sensor
//    cruza un threshold. Necesita ser template porque las alarmas pueden
//    dispararse en cualquier momento (fuera de la ventana 24h donde Meta
//    permite mensaje libre).

/**
 * v2 — el body original generaba `Params Words Ratio Exceeds Limit`:
 * Meta exige que el texto fijo sea suficientemente más largo que las
 * variables combinadas. Alargamos el body con contexto operacional
 * que es genuinamente útil para el admin (sugerencia de acción).
 */
export const sensorAlarmFired: WhatsAppTemplate = {
  name: "sensor_alarm_fired_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Notif al admin/gestor cuando un sensor Tuya cruza un umbral configurable (temperatura o humedad). Variables: 1=métrica (Temperatura/Humedad), 2=valor con unidad (ej. 81%), 3=ambiente (ej. Living · Casa A), 4=umbral con unidad (ej. > 80%).",
  components: [
    {
      type: "BODY",
      text: `Alerta en ${APP_NAME}: {{1}} en {{3}} pasó el límite que configuraste.\n\nValor actual: {{2}}\nLímite: {{4}}\n\nSi querés, revisá el ambiente (ventilación, temperatura, o la pila del sensor). Podés ver el historial completo en ${BRAND_HOST}/rooms.`,
      example: {
        body_text: [["humedad", "81%", "Living · Casa A", "> 80%"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Sensores") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 5b. Alarma de sensor T/H RESUELTA. Cuando el valor vuelve al rango. Mismo
//     motivo que la de disparo: puede ocurrir fuera de la ventana 24h.

export const sensorAlarmResolved: WhatsAppTemplate = {
  name: "sensor_alarm_resolved",
  language: "es",
  category: "UTILITY",
  description:
    "Notif al admin/gestor cuando un sensor Tuya vuelve a entrar en el rango configurado (alarma resuelta). Variables: 1=métrica (humedad/temperatura), 2=valor con unidad (ej. 78%), 3=ambiente (ej. Living · Casa A), 4=umbral con unidad (ej. > 80%).",
  components: [
    {
      type: "BODY",
      text: `Se normalizó la {{1}} en {{3}}: el valor volvió a {{2}}, dentro del límite que configuraste ({{4}}). No hace falta que hagas nada. El historial está en ${BRAND_HOST}/rooms.`,
      example: {
        body_text: [["humedad", "78%", "Living · Casa A", "> 80%"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Sensores") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 5c. Corte de luz detectado / resuelto (WIK-281). Disparado por el DP
//     `fault` del breaker. Como cualquier alarma, puede ocurrir fuera de la
//     ventana 24h → necesita template.

export const powerOutageFired: WhatsAppTemplate = {
  name: "power_outage_fired",
  language: "es",
  category: "UTILITY",
  description:
    "Notif al admin/gestor cuando la llave (breaker) reporta falta de tensión — probable corte de luz. Variable: 1=propiedad.",
  components: [
    {
      type: "BODY",
      text: `Alerta: posible corte de luz en {{1}}. La llave reportó falta de tensión, así que probablemente la propiedad se quedó sin energía. Te conviene revisar el medidor o consultar con la compañía eléctrica. El historial está en ${BRAND_HOST}/rooms.`,
      example: { body_text: [["Casa A"]] },
    },
    { type: "FOOTER", text: brandedFooter("Energía") },
  ],
};

export const powerOutageResolved: WhatsAppTemplate = {
  name: "power_outage_resolved",
  language: "es",
  category: "UTILITY",
  description:
    "Notif al admin/gestor cuando la llave (breaker) vuelve a tener tensión — volvió la luz. Variable: 1=propiedad.",
  components: [
    {
      type: "BODY",
      text: `Buenas noticias: volvió la luz en {{1}}. La llave se reconectó y la propiedad tiene energía de nuevo. No hace falta que hagas nada.`,
      example: { body_text: [["Casa A"]] },
    },
    { type: "FOOTER", text: brandedFooter("Energía") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 6. Recordatorio X horas antes del vencimiento de una tarea (WIK-124).
//    Disparado por el cron `/api/cron/alarm-reminders` cuando el assignee
//    tiene `alarm_hours_before` configurado en la task. Idempotente por
//    `alarm_notifications_sent`.

export const taskReminder: WhatsAppTemplate = {
  name: "task_reminder_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Recordatorio al assignee X horas antes del vencimiento de una tarea. Variables: 1=título, 2=propiedad, 3=cuándo (ej. 'en 2 horas' o 'hoy a las 16:00').",
  components: [
    {
      type: "BODY",
      text: `Recordatorio de tarea:\n\n*{{1}}*\nPropiedad: {{2}}\nVence: {{3}}\n\nVer detalles en ${BRAND_HOST}/tasks`,
      example: {
        body_text: [
          ["Limpieza salida huésped", APP_NAME, "en 2 horas"],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Tareas") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 7. Recordatorio X horas antes del check-in de una reserva (WIK-124).
//    Mismo cron, mismo flujo. Variables específicas a reserva (huésped
//    en lugar de título de tarea).

export const reservationCheckinReminder: WhatsAppTemplate = {
  name: "reservation_checkin_reminder_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Recordatorio al gestor/admin X horas antes del check-in de una reserva. Variables: 1=nombre huésped, 2=propiedad, 3=cuándo (ej. 'en 2 horas' o 'hoy a las 16:00').",
  components: [
    {
      type: "BODY",
      text: `Próximo check-in:\n\nHuésped: *{{1}}*\nPropiedad: {{2}}\nCheck-in: {{3}}\n\nVer detalles en ${BRAND_HOST}/dashboard`,
      example: {
        body_text: [
          ["Juana Pérez", APP_NAME, "en 2 horas"],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Reservas") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 8. Pre-checkin climate conditioning (WIK-125). Cuando hay un check-in
//    en 2h y la temp de la property está fuera del target range, el cron
//    /api/cron/pre-checkin-conditioning manda este template al gestor.
//    Buttons Quick Reply: SI / NO. El bot router maneja el reply y
//    dispara la Tuya scene si es SI.

export const preCheckinClimateAlert: WhatsAppTemplate = {
  name: "pre_checkin_climate_alert_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Alerta 2h antes de un check-in cuando la temp ambiente está fuera del rango target. Buttons Sí/No, el bot dispara la scene Tuya si SI. Variables: 1=property, 2=temp actual con °C, 3=rango target ('20°-25°'), 4='Está frío' o 'Está caliente'.",
  components: [
    {
      type: "BODY",
      text:
        "*Pre check-in en {{1}}*\n\n" +
        "Temperatura actual: *{{2}}* (ideal {{3}})\n" +
        "{{4}} para la llegada del huésped en 2 horas.\n\n" +
        "¿Querés que prenda la calefacción o el aire?",
      example: {
        body_text: [
          [APP_NAME, "14°C", "20°–25°", "Está frío"],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Pre check-in") },
    {
      type: "BUTTONS",
      buttons: [
        { type: "QUICK_REPLY", text: "Sí, prender" },
        { type: "QUICK_REPLY", text: "No, gracias" },
      ],
    },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 9. Updates de progreso 1h y 0h antes del check-in (WIK-125). Solo
//    informativo — sin botones — para que el gestor sepa si el ambiente
//    está aclimatando bien.

/**
 * v2 — el body original tenía 5 variables sobre poco texto fijo: Meta
 * rechazaba con error_subcode 2388293 (Params Words Ratio Exceeds Limit).
 * Reducido a 4 variables + más contexto explicativo en el cuerpo para
 * pasar la verificación de ratio. La temp inicial ahora se inlinea en
 * el `estado` (var 3) — ej. "Va bien (inició en 14°C)" — en lugar de
 * variable propia.
 */
export const preCheckinClimateUpdate: WhatsAppTemplate = {
  name: "pre_checkin_climate_update_v2",
  language: "es",
  category: "UTILITY",
  description:
    "Update informativo del progreso del acondicionamiento (sin buttons). Variables: 1=property, 2=temp actual con °C, 3=estado con context (ej. 'Va bien, inició en 14°C'), 4='1 hora' o 'menos de 30 minutos'.",
  components: [
    {
      type: "BODY",
      text:
        "Actualización de la temperatura antes del check-in.\n\n" +
        "Propiedad: *{{1}}*\n" +
        "Temperatura actual: *{{2}}*\n\n" +
        "Estado: {{3}}\n" +
        "Falta para el check-in: {{4}}\n\n" +
        `Si querés ajustar las estufas o el aire a mano, podés hacerlo desde Smart Life. El historial está en ${BRAND_HOST}/dashboard.`,
      example: {
        body_text: [
          [
            APP_NAME,
            "19°C",
            "Va bien, inició en 14°C",
            "1 hora",
          ],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Pre check-in") },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// 9. Bienvenida a staff (gestor/mantenimiento) — primer contacto.
// WIK-177: este template existe para abrir la ventana de 24h con un
// gestor/staff nuevo sin requerir que ellos escriban primero. El bot
// reconoce "ayuda" y devuelve el listado de comandos según rol
// (`headerFull` para admin/gestor, `headerStaff` para mantenimiento),
// así que la respuesta a la bienvenida se adapta sola.

export const staffWelcome: WhatsAppTemplate = {
  name: "staff_welcome",
  language: "es",
  category: "UTILITY",
  description:
    "Mensaje de bienvenida que abre la ventana de 24h con un staff nuevo (gestor/mantenimiento). Variable: 1=primer nombre del staff.",
  components: [
    {
      type: "BODY",
      text: `¡Hola {{1}}! Soy ${APP_NAME}, tu asistente de operaciones para propiedades de alquiler temporario.\n\nDesde acá podés consultar tareas pendientes, ver temperaturas/humedad de los ambientes, reportar problemas y más.\n\nMandame *ayuda* a este chat y te muestro qué podés hacer.`,
      example: {
        body_text: [["Juana"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Bienvenida") },
  ],
};

/**
 * `staff_welcome_v3` — notificación de activación de acceso (WIK-239).
 *
 * Reemplaza al v2 (que Meta clasificó MARKETING por el tono "Soy Tero,
 * tu asistente... mandame ayuda" + footer de marca → no entregaba
 * confiable). v3 es deliberadamente transaccional y corto: una sola
 * frase de "se activó tu acceso", SIN call-to-action promocional y SIN
 * footer de marca → Meta lo clasifica UTILITY → entrega sin límites de
 * marketing.
 *
 * Variables: 1=primer nombre, 2=propiedad(es) asignadas (lista natural
 * armada por `formatPropertyList`).
 */
export const staffWelcomeV3: WhatsAppTemplate = {
  name: "staff_welcome_v3",
  language: "es",
  category: "UTILITY",
  description:
    "Notificación de activación de acceso de operador. Variables: 1=primer nombre, 2=propiedad(es) asignadas (ej. 'Casa Merced y 14 de Julio').",
  components: [
    {
      // Meta rechaza variables al inicio o final del body (error 2388299).
      // Por eso `{{2}}` va seguido de "ya está activo." en vez de quedar
      // al final con solo el punto.
      type: "BODY",
      text: `Hola {{1}}, tu acceso de operador en {{2}} ya está activo.`,
      example: {
        body_text: [["Juana", "Casa Merced y 14 de Julio"]],
      },
    },
  ],
};

// ────────────────────────────────────────────────────────────────────────
// EN variants (WIK-151 P5). Meta trata `(name, language)` como pares
// distintos — el mismo `name` con `language: "en"` es un template separado
// que también requiere submit + approval. AUTH templates (Meta-provistos,
// caso de `guestCheckinCode`) NO necesitan EN variant porque Meta sirve el
// texto fijo por language code automáticamente — el envío decide en runtime.
//
// Convención: misma estructura que la variante ES, mismo `name`, mismos
// placeholders `{{N}}` en el mismo orden. Los exports usan sufijo `En`
// (ej. `staffTaskAssignedEn`).

export const guestCheckoutReminderEn: WhatsAppTemplate = {
  name: "guest_checkout_reminder_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of guest_checkout_reminder. Check-out reminder sent the day before with time and instructions. Variables: 1=name, 2=check-out date, 3=check-out time.",
  components: [
    {
      type: "BODY",
      text: `Hi {{1}}! We hope you're enjoying your stay.\n\nReminder: check-out is tomorrow {{2}} at {{3}}.\n\nBefore you leave, please:\n- Close windows and doors\n- Turn off the AC or heating\n- Leave the keys where you found them\n\nThanks for staying with us! If you'd like, let us know how your stay was.\n\n— ${APP_NAME}`,
      example: {
        body_text: [["John", "Sunday May 17", "10:00 AM"]],
      },
    },
    { type: "FOOTER", text: APP_NAME },
  ],
};

export const staffTaskAssignedEn: WhatsAppTemplate = {
  name: "staff_task_assigned_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of staff_task_assigned. Notifies staff when admin/manager assigns them a task from the panel. Variables: 1=title, 2=property, 3=type (cleaning/maintenance/supplies), 4=when, 5=description.",
  components: [
    {
      type: "BODY",
      text: "New task assigned:\n\n*{{1}}*\nProperty: {{2}}\nType: {{3}}\nWhen: {{4}}\n\nDetails: {{5}}\n\nReply \"OK\" to confirm. When finished, reply \"DONE\".",
      example: {
        body_text: [
          [
            "Guest check-out cleaning",
            APP_NAME,
            "cleaning",
            "Friday 15 at 11:00",
            "Restock towels, toilet paper and coffee.",
          ],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Operations") },
  ],
};

export const staffSupplyRequestReceivedEn: WhatsAppTemplate = {
  name: "staff_supply_request_received_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of staff_supply_request_received. Auto-reply to staff when they send a report (missing supply, damage, etc.). Confirms receipt and creates the task in the panel. Variables: 1=summarized report text.",
  components: [
    {
      type: "BODY",
      text: "We received your report:\n\n\"{{1}}\"\n\nIt's been logged as a pending task. We'll let you know when it's resolved. Thanks!",
      example: {
        body_text: [[`Missing toilet paper at ${APP_NAME}`]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Operations") },
  ],
};

export const sensorAlarmFiredEn: WhatsAppTemplate = {
  name: "sensor_alarm_fired_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of sensor_alarm_fired. Notifies admin/manager when a Tuya sensor crosses a configurable threshold (temperature or humidity). Variables: 1=metric (Temperature/Humidity), 2=value with unit (e.g. 81%), 3=room (e.g. Living · House A), 4=threshold with unit (e.g. > 80%).",
  components: [
    {
      type: "BODY",
      text: `Alert at ${APP_NAME}: {{1}} in {{3}} went past the limit you set.\n\nCurrent value: {{2}}\nLimit: {{4}}\n\nIf needed, check the room (ventilation, temperature, or the sensor battery). You can see the full history at ${BRAND_HOST}/rooms.`,
      example: {
        body_text: [["humidity", "81%", "Living · House A", "> 80%"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Sensors") },
  ],
};

export const sensorAlarmResolvedEn: WhatsAppTemplate = {
  name: "sensor_alarm_resolved",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of sensor_alarm_resolved. Notifies admin/manager when a Tuya sensor returns within the configured range (alarm cleared). Variables: 1=metric (humidity/temperature), 2=value with unit (e.g. 78%), 3=room (e.g. Living · House A), 4=threshold with unit (e.g. > 80%).",
  components: [
    {
      type: "BODY",
      text: `The {{1}} in {{3}} is back to normal: the value returned to {{2}}, within the limit you set ({{4}}). No action needed. You can see the history at ${BRAND_HOST}/rooms.`,
      example: {
        body_text: [["humidity", "78%", "Living · House A", "> 80%"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Sensors") },
  ],
};

export const powerOutageFiredEn: WhatsAppTemplate = {
  name: "power_outage_fired",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of power_outage_fired. Notifies admin/manager when the breaker reports loss of line voltage — likely power outage. Variable: 1=property.",
  components: [
    {
      type: "BODY",
      text: `Alert: possible power outage at {{1}}. The breaker reported a loss of line voltage, so the property likely lost power. You may want to check the meter or contact the utility company. The history is at ${BRAND_HOST}/rooms.`,
      example: { body_text: [["House A"]] },
    },
    { type: "FOOTER", text: brandedFooter("Energy") },
  ],
};

export const powerOutageResolvedEn: WhatsAppTemplate = {
  name: "power_outage_resolved",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of power_outage_resolved. Notifies admin/manager when the breaker regains line voltage — power is back. Variable: 1=property.",
  components: [
    {
      type: "BODY",
      text: `Good news: power is back at {{1}}. The breaker reconnected and the property has electricity again. No action needed on your side.`,
      example: { body_text: [["House A"]] },
    },
    { type: "FOOTER", text: brandedFooter("Energy") },
  ],
};

export const taskReminderEn: WhatsAppTemplate = {
  name: "task_reminder_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of task_reminder. Reminds the assignee X hours before a task is due. Variables: 1=title, 2=property, 3=when (e.g. 'in 2 hours' or 'today at 16:00').",
  components: [
    {
      type: "BODY",
      text: `Task reminder:\n\n*{{1}}*\nProperty: {{2}}\nDue: {{3}}\n\nSee details at ${BRAND_HOST}/tasks`,
      example: {
        body_text: [["Guest check-out cleaning", APP_NAME, "in 2 hours"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Tasks") },
  ],
};

export const reservationCheckinReminderEn: WhatsAppTemplate = {
  name: "reservation_checkin_reminder_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of reservation_checkin_reminder. Reminds the manager/admin X hours before a reservation check-in. Variables: 1=guest name, 2=property, 3=when (e.g. 'in 2 hours' or 'today at 16:00').",
  components: [
    {
      type: "BODY",
      text: `Upcoming check-in:\n\nGuest: *{{1}}*\nProperty: {{2}}\nCheck-in: {{3}}\n\nSee details at ${BRAND_HOST}/dashboard`,
      example: {
        body_text: [["Jane Smith", APP_NAME, "in 2 hours"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Reservations") },
  ],
};

export const preCheckinClimateAlertEn: WhatsAppTemplate = {
  name: "pre_checkin_climate_alert_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of pre_checkin_climate_alert. Alert 2h before check-in when ambient temperature is outside the target range. Buttons Yes/No; bot triggers Tuya scene if YES. Variables: 1=property, 2=current temp with °C, 3=target range ('20°-25°'), 4='It's cold' or 'It's hot'.",
  components: [
    {
      type: "BODY",
      text:
        "*Pre check-in at {{1}}*\n\n" +
        "Current temperature: *{{2}}* (ideal {{3}})\n" +
        "{{4}} for the guest's arrival in 2 hours.\n\n" +
        "Want me to turn on the heating or AC?",
      example: {
        body_text: [[APP_NAME, "14°C", "20°–25°", "It's cold"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Pre check-in") },
    {
      type: "BUTTONS",
      buttons: [
        { type: "QUICK_REPLY", text: "Yes, turn on" },
        { type: "QUICK_REPLY", text: "No, thanks" },
      ],
    },
  ],
};

export const preCheckinClimateUpdateEn: WhatsAppTemplate = {
  name: "pre_checkin_climate_update_v2",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of pre_checkin_climate_update. Informational progress update of the conditioning (no buttons). Variables: 1=property, 2=current temp with °C, 3=status with context (e.g. 'Going well, started at 14°C'), 4='1 hour' or 'less than 30 minutes'.",
  components: [
    {
      type: "BODY",
      text:
        "Temperature update before check-in.\n\n" +
        "Property: *{{1}}*\n" +
        "Current temperature: *{{2}}*\n\n" +
        "Status: {{3}}\n" +
        "Time until check-in: {{4}}\n\n" +
        `If you want to adjust the heaters or AC by hand, you can do it in Smart Life. The history is at ${BRAND_HOST}/dashboard.`,
      example: {
        body_text: [
          [APP_NAME, "19°C", "Going well, started at 14°C", "1 hour"],
        ],
      },
    },
    { type: "FOOTER", text: brandedFooter("Pre check-in") },
  ],
};

export const staffWelcomeEn: WhatsAppTemplate = {
  name: "staff_welcome",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant of staff_welcome. Opens the 24h window on first contact with a new manager/staff member. Variable: 1=first name.",
  components: [
    {
      type: "BODY",
      text: `Hi {{1}}! I'm ${APP_NAME}, your operations assistant for short-term rentals.\n\nFrom this chat you can check pending tasks, see room temperature/humidity, report issues, and more.\n\nSend me *help* to see what you can do.`,
      example: {
        body_text: [["Jane"]],
      },
    },
    { type: "FOOTER", text: brandedFooter("Welcome") },
  ],
};

/**
 * EN variant of staff_welcome_v3 — operator access activation notice.
 * Variables: 1=first name, 2=property list pre-formatted by caller.
 */
export const staffWelcomeV3En: WhatsAppTemplate = {
  name: "staff_welcome_v3",
  language: "en",
  category: "UTILITY",
  description:
    "EN variant: operator access activation notice. Variables: 1=first name, 2=assigned property/properties (e.g. 'Casa Merced and 14 de Julio').",
  components: [
    {
      type: "BODY",
      text: `Hi {{1}}, your operator access for {{2}} is now active.`,
      example: {
        body_text: [["Jane", "Casa Merced and 14 de Julio"]],
      },
    },
  ],
};

// ────────────────────────────────────────────────────────────────────────

/**
 * Full registry — useful for iterating in scripts or admin UI.
 *
 * NOTA WIK-78: `guestCheckinCode` queda fuera del registry. Tuvimos
 * 7 intentos de submit:
 *   v1-v5 (UTILITY) → REJECTED · INCORRECT_CATEGORY (classifier ML
 *       de Meta clasifica "código de acceso a huésped" como AUTH)
 *   v6 (MARKETING) → REJECTED · INCORRECT_CATEGORY
 *   v7 (AUTHENTICATION) → 400 · "WABA does not have permission to
 *       create message template" (subcode 2388185)
 *
 * El WABA del operator no tiene Authentication products habilitados
 * — requiere upgrade en Meta Business Manager → Security Settings →
 * OTP Configuration. Ver WIK-NN (creado al cerrar WIK-78).
 *
 * Workaround mientras: el código de check-in se manda como mensaje
 * libre cuando el huésped escribe primero (dentro de la ventana 24h),
 * o se le pide que escriba al WA antes del check-in. La info ya está
 * en su email de confirmación de Airbnb de todas formas.
 */
export const taskStatusUpdate: WhatsAppTemplate = {
  name: "staff_task_status_update_v1", language: "es", category: "UTILITY",
  description: "Actualización de una tarea reportada. Variables: título, propiedad, estado, enlace.",
  components: [{ type: "BODY", text: "Actualización de tu reporte:\n\nTarea: {{1}}\nPropiedad: {{2}}\nEstado: {{3}}\n\nDetalles: {{4}}\nGracias por tu reporte.",
    example: { body_text: [["Reparar canilla", "Casa Bosque", "Hecha", `https://${BRAND_HOST}/tasks`]] } }],
};
export const dailyEnergyReport: WhatsAppTemplate = {
  name: "daily_energy_report_v1", language: "es", category: "UTILITY",
  description: "Reporte operativo diario solicitado por el administrador. Variables: resumen, enlace.",
  components: [{ type: "BODY", text: "Tu reporte diario de energía:\n\n{{1}}\n\nReporte completo: {{2}}\nDatos de tus propiedades administradas.",
    example: { body_text: [["Consumo de ayer: 18 kWh", `https://${BRAND_HOST}/energy`]] } }],
};

export const leakageTemplates: WhatsAppTemplate[] = [
  {
    name: "current_leakage_detected",
    language: "es",
    category: "UTILITY",
    description: "Detección de fuga por la llave. Propiedad y fecha/hora local.",
    components: [{
      type: "BODY",
      text: "Alerta eléctrica en {{1}}. La llave reportó una fuga de corriente el {{2}}. Se requiere revisión por un electricista.",
      example: { body_text: [["Casa A", "17/12/2026 a las 16:37:53"]] },
    }, { type: "FOOTER", text: brandedFooter("Energía") }],
  },
  {
    name: "current_leakage_signal_cleared",
    language: "es",
    category: "UTILITY",
    description: "Resumen de fuga y retorno de la señal a cero. No confirma seguridad.",
    components: [{
      type: "BODY",
      text: "Alerta eléctrica en {{1}}. La llave reportó una fuga de corriente el {{2}}. La señal volvió a cero el {{3}}. Esto no confirma que la instalación sea segura. Se requiere revisión por un electricista.",
      example: { body_text: [["Casa A", "17/12/2026 a las 16:37:53", "17/12/2026 a las 16:38:04"]] },
    }, { type: "FOOTER", text: brandedFooter("Energía") }],
  },
];

export const allTemplates: WhatsAppTemplate[] = [
  ...leakageTemplates,
  taskStatusUpdate,
  dailyEnergyReport,
  // guestCheckinCode → DESHABILITADO, ver nota arriba.
  // ES variants (originales).
  guestCheckoutReminder,
  staffTaskAssigned,
  staffSupplyRequestReceived,
  sensorAlarmFired,
  // Alarma resuelta + corte de luz: templates para entregar fuera de la
  // ventana 24h (igual que sensor_alarm_fired_v2).
  sensorAlarmResolved,
  powerOutageFired,
  powerOutageResolved,
  // WIK-124 — recordatorios disparados por cron alarm-reminders.
  taskReminder,
  reservationCheckinReminder,
  // WIK-125 — climate conditioning pre check-in.
  preCheckinClimateAlert,
  preCheckinClimateUpdate,
  // WIK-177 — onboarding inicial de gestor/mantenimiento.
  // WIK-239: v3 (UTILITY, transaccional) reemplaza a v2 (que Meta
  // clasificó MARKETING → no entregaba). v1 (staff_welcome) queda como
  // fallback APPROVED hasta que Meta apruebe v3.
  staffWelcome,
  staffWelcomeV3,
  // WIK-151 P5 — EN variants. Meta los trata como templates separados
  // (mismo `name`, language: "en"). Hay que submitearlos por separado;
  // mientras Meta los aprueba, el helper `sendKapsoTemplateWithFallback`
  // hace fallback a la variante ES si la EN falla.
  guestCheckoutReminderEn,
  staffTaskAssignedEn,
  staffSupplyRequestReceivedEn,
  sensorAlarmFiredEn,
  sensorAlarmResolvedEn,
  powerOutageFiredEn,
  powerOutageResolvedEn,
  taskReminderEn,
  reservationCheckinReminderEn,
  preCheckinClimateAlertEn,
  preCheckinClimateUpdateEn,
  staffWelcomeEn,
  staffWelcomeV3En,
];

/**
 * Formatea una lista de nombres en lenguaje natural ("Casa Merced",
 * "Casa Merced y 14 de Julio", "Casa Merced, 14 de Julio y Quinta del
 * Sol"). Usado por el caller de `staff_welcome_v3` para armar la variable
 * `{{2}}` desde las propiedades asignadas al staff.
 *
 * Para 0 propiedades devuelve un fallback genérico — Meta rechaza vars
 * vacías y `staff_welcome_v3` con `{{2}}=""` falla con error de validation.
 */
export function formatPropertyList(
  names: string[],
  lang: "es" | "en",
): string {
  if (names.length === 0) {
    return lang === "es" ? "tus propiedades" : "your properties";
  }
  if (names.length === 1) return names[0];
  if (names.length === 2) {
    const conn = lang === "es" ? " y " : " and ";
    return names.join(conn);
  }
  // 3+: "A, B y C" (es) / "A, B, and C" (en, oxford comma)
  const head = names.slice(0, -1).join(", ");
  const last = names[names.length - 1];
  const conn = lang === "es" ? " y " : ", and ";
  return `${head}${conn}${last}`;
}
