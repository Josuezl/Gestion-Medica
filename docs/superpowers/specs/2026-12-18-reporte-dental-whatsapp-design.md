# Enviar el reporte odontológico por WhatsApp — diseño corto

Aprobado por Josué el 2026-12-18.

## Intención
Cambio solicitado: el reporte odontológico para el paciente (`/consultations/{id}/print/plan-trabajo`) debe poder enviarse por WhatsApp con la misma estructura que la orden de laboratorio, la incapacidad, la referencia y la solicitud de estudios.

## Objetivos
- Botón "Enviar por WhatsApp" junto a "Imprimir reporte para el paciente" en el expediente (pestaña Odontograma y detalle de cada consulta dental del historial).
- El enlace enviado abre el reporte directamente (un toque), sin iniciar sesión ni escribir el código: el código va dentro del enlace (`?code=`).

## No objetivos
- No se agrega WhatsApp al modal "Consulta guardada" (la consulta médica tampoco lo tiene).
- No se cambia el contenido ni el diseño del reporte.

## Anti-objetivos
- Un enlace sin código que muestre datos de salud a quien adivine el id de la consulta.
- Romper el acceso actual del personal con sesión (debe seguir entrando sin código).

## Restricciones
- Solo lectura: no hay SQL nuevo ni cambios en rutas `/api/guardar/...` (`docs/despliegue-sin-errores.md`).
- Mismo patrón que `/consultations/{id}/print`: `loadPublicDocument` (sesión de la misma clínica, o código válido) y `DocumentCodeGate` si falta o falla el código.

## Enfoques
1. **Elegido:** enlace con `?code=` y acceso vía `loadPublicDocument`, igual que los demás documentos. El paciente abre con un toque; sin código ve la pantalla para escribirlo.
2. Descartado: enlace sin código (expone datos de salud a quien tenga el id).
3. Descartado: dos opciones (seguro/directo) como la receta: Josué pidió no usar apertura por código; el resto de documentos usa una sola opción.

## Decisiones
- `WhatsAppShareModal` gana `docType: 'dental'`: enlace `${appUrl}/consultations/${id}/print/plan-trabajo?code=${verification_code}`, texto "Hola {nombre}, el {doctor} te ha compartido su reporte odontológico:\n{enlace}", etiqueta "reporte odontológico".
- La página del reporte deja de exigir sesión: usa `loadPublicDocument('consultations', id, code)`; si la consulta no es `tipo = 'DENTAL'`, 404. El odontograma y el estado anterior se cargan con el cliente de servicio después de autorizar (como ya hace `/print`).
- El botón aparece solo donde el componente padre ya maneja `WhatsAppShareModal` (expediente: `PatientDetailsClient`, `PatientHistoryTabs`); en `ListadoConsultas` e `HistorySummaryModals` no se muestra.

## Para quien construye
Nombres internos de props, estilo del botón (seguir los botones de WhatsApp existentes del expediente) y estructura de las pruebas.
