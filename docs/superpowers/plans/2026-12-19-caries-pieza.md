# Caries y Obturación de pieza completa en el odontograma

Aprobado por Josué el 2026-12-19.

1. Habilitar `CARIES` y `OBTURACION` en `utils/odontograma.ts` para cara y pieza. Conservar el formato del odontograma y usar la validación existente por nivel.
2. En `iconos.tsx`, rellenar la corona de Caries y dibujar un rayado diagonal para Obturación con el color del estado. Reutilizar `SimboloPieza` para los íconos del molar. Pasar el nivel desde el menú, la pestaña Odontograma, el historial de trabajos y el reporte impreso. Revisar que los listados identifiquen la pieza y que el reporte muestre «—» como superficie de ambos hallazgos de pieza completa.
3. Destacar ambos botones en el menú de pieza con borde y fondo ámbar y la etiqueta «Nuevo» antes del 2027-01-04 en Honduras. Exportar `HALLAZGOS_PIEZA_NUEVOS_HASTA` y la función pura `esHallazgoPiezaNuevo`. Conservar «Caries» y «Obturación» como nombres accesibles exactos de los radios.
4. Probar la aceptación de ambas marcas de pieza y los dos días del límite en `tests/odontograma.test.ts`. En `e2e/odontologia.spec.ts`, comprobar ambas etiquetas con reloj fijo, guardar una caries pendiente en la pieza 46 y una obturación realizada en otra pieza. Verificar las dos filas sin superficie en «Plan de trabajo» y «Realizado en esta consulta».
5. Ejecutar `npx tsc --noEmit`, `npm run lint`, `npm test` y `npm run test:e2e -- e2e/odontologia.spec.ts`. Usar solo Supabase local y esperar si otro proceso usa el puerto 3100. Guardar una captura del menú de pieza con ambos botones marcados como «Nuevo».

Trabajar en `feat/caries-pieza` desde `origin/main`, con este plan en el primer commit. Añadir `Co-Authored-By: Codex <noreply@openai.com>` a los commits. Mantener el trabajo local, sin cambios en `AGENTS.md`, SQL o `supabase/`.
