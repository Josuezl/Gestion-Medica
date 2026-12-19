# Reporte odontológico por WhatsApp — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enviar el reporte odontológico (`/consultations/{id}/print/plan-trabajo`) por WhatsApp con un enlace que el paciente abre sin sesión.

**Architecture:** La página del reporte pasa a autorizar con `loadPublicDocument` (sesión de la clínica o `?code=` válido), como `/consultations/[id]/print`. `WhatsAppShareModal` gana el tipo `'dental'`. `DetalleConsultaDental` y `OdontogramaTab` reciben un callback opcional que abre el modal desde el expediente.

**Tech Stack:** Next.js (leer `node_modules/next/dist/docs/` si se toca algo de rutas), Supabase, Playwright (`npm run test:e2e`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-reporte-dental-whatsapp-design.md`

## Global Constraints
- Sin SQL nuevo y sin tocar rutas `/api/guardar/...`.
- Texto del mensaje: `Hola ${patient.first_name}, el ${docName} te ha compartido su reporte odontológico:\n${docLink}`.
- Enlace: `${appUrl}/consultations/${id}/print/plan-trabajo?code=${verification_code}`.
- Etiqueta del documento: `reporte odontológico`. Texto del botón: `Enviar por WhatsApp`.
- Interfaz en español; seguir el estilo de los botones de WhatsApp ya existentes en el expediente.

## Review Focus
- Consulta **médica** (no DENTAL) abierta en `/plan-trabajo?code=<su código>` → 404, no un reporte vacío (Task 1 lo prueba).
- Personal de **otra clínica** con sesión y sin código → pantalla de código, no el reporte (cubierto por `loadPublicDocument`; Task 1 prueba el caso sin sesión).
- Consulta sin `verification_code` → el botón de WhatsApp no aparece (Task 2).
- Paciente sin teléfono → el modal sigue abriendo WhatsApp sin número, como los demás documentos (comportamiento existente, sin prueba nueva).
- En la pestaña Odontograma, odontograma cuya consulta no está en la lista cargada → no se muestra el botón (Task 2).

---

### Task 1: El reporte se abre con sesión o con código

**Files:**
- Modify: `app/consultations/[id]/print/plan-trabajo/page.tsx`
- Test: `e2e/odontologia.spec.ts` (paso nuevo en `'la consulta dental queda en el expediente, el historial médico y el reporte para el paciente'`, más una prueba nueva)

**Interfaces:**
- Consumes: `loadPublicDocument<Doc>('consultations', id, code)` de `utils/publicDocument.ts`; `DocumentCodeGate` de `app/components/DocumentCodeGate.tsx`.
- Produces: la ruta `/consultations/{id}/print/plan-trabajo?code={verification_code}` accesible sin sesión.

- [ ] **Step 1: Pruebas que fallan.** En el paso "El reporte incluye…", después de leer `verification_code`, abrir un contexto sin sesión (`browser.newContext()` con el `baseURL` del proyecto) y afirmar:
  - `/consultations/${consultaId}/print/plan-trabajo?code=${verification_code}` muestra el heading `Consulta y plan de tratamiento`.
  - `/consultations/${consultaId}/print/plan-trabajo` (sin código) no muestra ese heading y muestra el campo para escribir el código.
  - `?code=XXXXXX` incorrecto: igual que sin código, con el mensaje de error del gate.
  Prueba nueva `'el reporte odontológico no se abre para una consulta médica'`: crea una consulta médica del paciente vía `rest`, y sin sesión abre `/plan-trabajo?code=<su código>` → respuesta 404.
- [ ] **Step 2:** `npm run test:e2e -- e2e/odontologia.spec.ts` → FALLA (hoy sin sesión responde 404).
- [ ] **Step 3: Implementar.** La página recibe `searchParams` y lee `code` como en `app/consultations/[id]/print/page.tsx:32-34`. Llama `loadPublicDocument('consultations', id, code)`: `notfound` → `notFound()`; `gate` → `<DocumentCodeGate basePath={`/consultations/${id}/print/plan-trabajo`} hasError={!!access.hasError} docLabel="Reporte odontológico" />`; si `doc.tipo !== 'DENTAL'` → `notFound()`. Usar `doc`, `patient`, `doctor`, `clinic` del resultado en lugar del select con joins y `getSessionProfile`. Crear el cliente de servicio una vez y pasarlo a `cargarOdontograma` y `cargarEstadoAnterior` con `doc.clinic_id`. Mantener `ConsultaReporte` solo con lo que se usa.
- [ ] **Step 4:** `npm run test:e2e -- e2e/odontologia.spec.ts` → PASA. `npm run lint` y `npx tsc --noEmit` sin errores.
- [ ] **Step 5: Commit** `feat(odontologia): el reporte para el paciente se abre con su código`.

### Task 2: Botón y modal de WhatsApp para el reporte

**Files:**
- Modify: `app/dashboard/components/WhatsAppShareModal.tsx`
- Modify: `app/dashboard/odontologia/components/DetalleConsultaDental.tsx`
- Modify: `app/dashboard/odontologia/OdontogramaTab.tsx`
- Modify: `app/dashboard/patients/[id]/PatientDetailsClient.tsx` (estado `whatsappShare`, ~línea 141; handlers ~156-170; `<OdontogramaTab>` ~1179; `<DetalleConsultaDental>` ~1345)
- Modify: `app/dashboard/components/PatientHistoryTabs.tsx` (modal ~632; `<DetalleConsultaDental>` ~300)
- Test: `e2e/odontologia.spec.ts`

**Interfaces:**
- Consumes: Task 1 (el enlace con `?code=` abre el reporte).
- Produces: `docType` de `WhatsAppShareModal` acepta `'dental'`. `DetalleConsultaDental` acepta `onWhatsApp?: () => void`; `OdontogramaTab` acepta `onWhatsApp?: (consultaId: string) => void`. Sin callback, no se muestra el botón (así `ListadoConsultas` e `HistorySummaryModals` no cambian).

- [ ] **Step 1: Prueba que falla** `'el odontólogo envía el reporte odontológico por WhatsApp'`: guarda una consulta dental (reutilizar el flujo existente o crear vía UI), registra un teléfono al paciente vía `rest` (`phone: '+504 9999-0000'`), intercepta `window.open` con `page.addInitScript` guardando la URL en `window.__whatsapp`. En el expediente:
  - Pestaña Odontograma → botón `Enviar por WhatsApp` → en el diálogo, opción `Enviar enlace de reporte odontológico` → `window.__whatsapp` empieza con `https://api.whatsapp.com/send?phone=50499990000&text=` y su `text` decodificado contiene `te ha compartido su reporte odontológico:` y `/consultations/${consultaId}/print/plan-trabajo?code=${verification_code}`.
  - Mismo resultado desde el detalle de la consulta dental del historial.
- [ ] **Step 2:** `npm run test:e2e -- e2e/odontologia.spec.ts -g "WhatsApp"` → FALLA (no existe el botón).
- [ ] **Step 3: Implementar.**
  - `WhatsAppShareModal`: agregar `'dental'` a la unión de `docType` (y a la del estado `whatsappShare` de `PatientDetailsClient`), con `docLink`, `docNoun = 'su reporte odontológico'` y `docLabel = 'reporte odontológico'` según las constantes globales. Una sola opción, como `laborder`. Actualizar el comentario de cabecera.
  - `DetalleConsultaDental`: botón `Enviar por WhatsApp` junto a "Imprimir reporte para el paciente", solo si hay `onWhatsApp`.
  - `OdontogramaTab`: botón junto a "Imprimir reporte para el paciente", solo si hay `onWhatsApp`; llama `onWhatsApp(seleccionado.consultaId)`.
  - `PatientDetailsClient`: `handleWhatsAppDentalShare(consulta)` → `setWhatsappShare({ doc: consulta, docType: 'dental' })`. Para `OdontogramaTab`, buscar la consulta por `consultaId` en `consultations`; pasar `onWhatsApp` solo si existe y tiene `verification_code`. Para `DetalleConsultaDental`, pasar `onWhatsApp` solo si `consult.verification_code`.
  - `PatientHistoryTabs`: igual para `DetalleConsultaDental`, reutilizando su modal (hoy fija `docType` de receta: generalizar su estado a `{ doc, docType }` como en `PatientDetailsClient`).
- [ ] **Step 4:** `npm run test:e2e -- e2e/odontologia.spec.ts` y `npm test` → PASAN. `npm run lint`, `npx tsc --noEmit` sin errores.
- [ ] **Step 5: Commit** `feat(odontologia): enviar el reporte para el paciente por WhatsApp`.
