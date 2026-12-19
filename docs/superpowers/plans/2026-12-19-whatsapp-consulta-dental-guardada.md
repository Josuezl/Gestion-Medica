# WhatsApp en el aviso "Consulta guardada" (consulta dental) — plan

Aprobado por Josué el 2026-12-19: solo consulta dental (la médica no cambia). Continúa `docs/superpowers/specs/2026-12-18-reporte-dental-whatsapp-design.md`.

**Goal:** tras guardar una consulta dental, el aviso "Consulta guardada exitosamente" ofrece enviar el reporte odontológico por WhatsApp, con el mismo `WhatsAppShareModal` (`docType: 'dental'`) que el expediente.

## Global Constraints
- Sin SQL. La ruta `/api/guardar/consulta-dental` solo crece: se agrega el campo **opcional** `verificationCode: string | null` a la respuesta; no se quita ni renombra nada (`docs/despliegue-sin-errores.md`, regla 3).
- Texto del botón: `Enviar reporte por WhatsApp`. El modal y el mensaje son los existentes de `docType: 'dental'`.
- Si no hay código (falla la lectura), el botón no aparece y el guardado NO falla ni agrega aviso.

## Review Focus
- La lectura del código falla → consulta guardada igual, sin botón (lo cubre la prueba unitaria de Task 1).
- Pestaña vieja que no conoce `verificationCode` → nada cambia para ella (campo opcional).
- Guardado por un administrador (no odontólogo) → el mensaje usa el nombre de quien guardó (igual que `doctor_id`).

### Task 1: La respuesta del guardado incluye el código
**Files:** `utils/guardado/consulta-dental.ts`; prueba unitaria en `tests/` (sigue el patrón de las pruebas existentes de guardado si las hay; si no, prueba e2e en Task 2 basta y lo dices).
- Después del RPC `guardar_consulta_dental`, leer `verification_code` de `consultations` por `id` con el mismo cliente (`.select('verification_code').eq('id', consultationId).maybeSingle()`); en error → `null` con `console.error`, sin warning.
- Tipo de éxito: agregar `verificationCode: string | null`. Devolverlo en el objeto de éxito.
- Commit: `feat(odontologia): el guardado dental devuelve el código de verificación`.

### Task 2: Botón en el aviso
**Files:** `app/dashboard/odontologia/consulta/nueva/NuevaConsultaDentalClient.tsx` (`ConsultaGuardada` ~56, `setConsultaGuardada` ~240, `ConsultaGuardadaModal` ~451), `app/dashboard/odontologia/consulta/nueva/page.tsx` (pasar el doctor: `first_name`, `last_name`, `gender` de `session.profile`), `e2e/odontologia.spec.ts`.
- `ConsultaGuardada` gana `verificationCode: string | null`. El modal recibe `paciente` (`first_name`, `phone`) y `doctor`; muestra `Enviar reporte por WhatsApp` solo con código; al tocarlo abre `WhatsAppShareModal` con `presc={{ id, verification_code, user_profiles: doctor }}`, `docType="dental"`, `appUrl` de `useAppOrigin()` (como `PatientDetailsClient`). El `WhatsAppShareModal` debe verse encima del aviso (z-index 9999 ya lo tiene; verifica).
- e2e (extender la prueba que guarda la consulta dental, o una nueva): con `phone` del paciente y `window.open` interceptado, tras guardar, el aviso muestra el botón; al elegir `Enviar enlace de reporte odontológico` la URL empieza con `https://api.whatsapp.com/send?phone=<dígitos>&text=` y el texto contiene `te ha compartido su reporte odontológico:` y `/consultations/${consultationId}/print/plan-trabajo?code=${verification_code}` (código leído vía `rest`). Afirma también que la respuesta JSON del guardado trae `verificationCode` igual al de la base.
- Commit: `feat(odontologia): enviar el reporte por WhatsApp al guardar la consulta`.
