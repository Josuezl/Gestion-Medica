'use client'

import Link from 'next/link'
import { formatDateTimeHN } from '@/utils/datetime'
import { denticionPorEdad, estadoVacio, type Cara, type Denticion, type EstadoOdontograma, type Marca, type Nivel, type Region } from '@/utils/odontograma'
import { rutaNuevaConsulta } from '@/utils/rutaConsulta'
import { BotonWhatsAppReporteDental } from './components/DetalleConsultaDental'
import Odontograma, { descripcion, ubicacion } from './components/Odontograma'
import { IconoHallazgo } from './components/iconos'

export type OdontogramaGuardado = {
  id: string
  consultaId: string
  fecha: string
  denticion: Denticion
  estado: EstadoOdontograma | null
}

function listaDeMarcas(estado: EstadoOdontograma, denticion: Denticion) {
  const marcas: { lugar: string; detalle: string; nivel: Nivel; marca?: Marca }[] = []

  for (const [numero, pieza] of Object.entries(estado.piezas)) {
    const fdi = Number(numero)
    const detalle = descripcion(pieza.pieza, pieza.nota)
    if (detalle) marcas.push({ lugar: ubicacion({ nivel: 'pieza', fdi }), detalle, nivel: 'pieza', marca: pieza.pieza })

    for (const [cara, marca] of Object.entries(pieza.caras ?? {})) {
      const detalleCara = descripcion(marca)
      if (detalleCara) marcas.push({ lugar: ubicacion({ nivel: 'cara', fdi, cara: cara as Cara }), detalle: detalleCara, nivel: 'cara', marca })
    }
  }

  for (const [region, marca] of Object.entries(estado.regiones)) {
    const detalle = descripcion(marca, marca?.nota)
    if (detalle) marcas.push({ lugar: ubicacion({ nivel: 'region', region: region as Region }, denticion), detalle, nivel: 'region', marca })
  }
  return marcas
}

export default function OdontogramaTab({ patientId, birthDate, historial, isDentist, seleccionado, onSeleccionar, onWhatsApp }: {
  patientId: string
  birthDate: string | null
  historial: OdontogramaGuardado[] | null
  isDentist: boolean
  seleccionado?: OdontogramaGuardado
  onSeleccionar: (id: string) => void
  onWhatsApp?: (consultaId: string) => void
}) {
  const sinHistorial = historial?.length === 0
  const marcas = seleccionado?.estado ? listaDeMarcas(seleccionado.estado, seleccionado.denticion) : []

  return (
    <section style={{ minWidth: 0, display: 'grid', gap: '1rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: sinHistorial ? 'center' : 'end', justifyContent: 'space-between', gap: '0.75rem' }}>
        {sinHistorial && <p>Este paciente todavía no tiene odontogramas guardados.</p>}
        {seleccionado && (
          <label>
            <span className="form-label">Fecha del odontograma</span>
            <select className="form-input" value={seleccionado.id} onChange={(event) => onSeleccionar(event.target.value)}>
              {historial?.map(({ id, fecha }, indice) => (
                <option key={id} value={id}>
                  {formatDateTimeHN(fecha)}{indice === 0 ? ' (Actual)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
          {seleccionado && (
            <a className="btn btn-primary" href={`/consultations/${seleccionado.consultaId}/print/plan-trabajo`} target="_blank" rel="noopener noreferrer">
              Imprimir reporte para el paciente
            </a>
          )}
          {seleccionado && onWhatsApp && (
            <BotonWhatsAppReporteDental onClick={() => onWhatsApp(seleccionado.consultaId)} />
          )}
          {isDentist && (
            <Link className="btn btn-primary" href={rutaNuevaConsulta(patientId, null, true)}>Nueva consulta dental</Link>
          )}
        </div>
      </div>

      {sinHistorial ? (
        <Odontograma estado={estadoVacio()} denticion={denticionPorEdad(birthDate)} soloLectura />
      ) : seleccionado?.estado ? (
        <>
          <Odontograma estado={seleccionado.estado} denticion={seleccionado.denticion} soloLectura />
          <div>
            <h3>Tratamientos y notas</h3>
            {marcas.length > 0 ? (
              <ul style={{ paddingLeft: '1.25rem', display: 'grid', gap: '0.35rem', overflowWrap: 'anywhere' }}>
                {marcas.map(({ lugar, detalle, nivel, marca }) => (
                  <li key={lugar}>
                    {marca && <><IconoHallazgo hallazgo={marca.hallazgo} estado={marca.estado} nivel={nivel} size={18} />{' '}</>}
                    <strong>{lugar}</strong> · {detalle}
                  </li>
                ))}
              </ul>
            ) : <p>Este odontograma no tiene tratamientos ni notas.</p>}
          </div>
        </>
      ) : (
        <p>No se pudo cargar el odontograma.</p>
      )}
    </section>
  )
}
