import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Page } from '@playwright/test'
import { SEDE_E2E, USUARIOS_E2E, statusSupabaseLocal } from './entorno'
import { test, expect } from './fixtures'
import { validarEntornoE2e } from './guardia-entorno'
import { CLINICA_E2E } from './rest'

const opciones = { auth: { autoRefreshToken: false, persistSession: false } }
const ACTIVATED_ERROR = 'Este miembro ya activó su cuenta. Para cambiarle el correo, dale de baja y crea una cuenta nueva.'

const accesoTest = test.extend<{
  invitacion: { admin: SupabaseClient; anon: SupabaseClient; id: string; email: string; token: string; name: string }
}>({
  invitacion: async ({}, usar) => {
    const status = statusSupabaseLocal()
    validarEntornoE2e({ url: status.API_URL, serviceKey: status.SERVICE_ROLE_KEY })
    const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, opciones)
    const anon = createClient(status.API_URL, status.ANON_KEY, opciones)
    const suffix = randomUUID()
    const email = `invitado-${suffix}@e2e.test`
    const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email })
    if (error) throw error
    const id = data.user.id
    const name = `Médico Correo ${suffix.slice(0, 8)}`
    try {
      const { error: profileError } = await admin.from('user_profiles').upsert({
        id, clinic_id: CLINICA_E2E, default_location_id: SEDE_E2E,
        first_name: name, last_name: 'E2E', role: 'DOCTOR', is_org_admin: false,
      })
      if (profileError) throw profileError
      await usar({ admin, anon, id, email, token: data.properties.hashed_token, name })
    } finally {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(id)
      if (cleanupError) throw cleanupError
    }
  },
})

async function abrirEditor(page: Page, name: string) {
  await page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: 'Editar' }).click()
  return page.getByRole('dialog', { name: 'Editar miembro' })
}

function confirmarCambio(page: Page, email: string) {
  page.once('dialog', async dialog => {
    const message = dialog.message()
    await dialog.accept()
    expect(message).toBe(`¿Cambiar el correo a ${email} y reenviar la invitación? El enlace anterior dejará de funcionar.`)
  })
}

accesoTest('reenvía al correo actual y luego lo corrige e invalida el enlace anterior', async ({ comoAdmin, invitacion }) => {
  await comoAdmin.goto('/dashboard/config')
  const editor = await abrirEditor(comoAdmin, invitacion.name)
  const acceso = editor.getByRole('region', { name: 'Correo de acceso' })

  await expect(acceso.getByText(invitacion.email, { exact: true })).toBeVisible()
  await expect(acceso.getByText('Pendiente de activar')).toBeVisible()
  await expect(editor.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
  expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await acceso.getByRole('button', { name: 'Reenviar invitación', exact: true }).click()
  await expect(acceso.getByRole('status')).toHaveText(`Invitación reenviada a ${invitacion.email}.`)
  await expect(acceso.getByText(invitacion.email, { exact: true })).toBeVisible()
  const actual = await invitacion.admin.auth.admin.getUserById(invitacion.id)
  expect(actual.data.user?.email).toBe(invitacion.email)

  const emailNuevo = `corregido-${randomUUID()}@e2e.test`
  await acceso.getByRole('textbox', { name: 'Correo nuevo' }).fill(emailNuevo)
  confirmarCambio(comoAdmin, emailNuevo)
  await acceso.getByRole('button', { name: 'Cambiar correo y reenviar invitación' }).click()

  await expect(acceso.getByRole('status')).toHaveText(`Correo actualizado. Invitación reenviada a ${emailNuevo}.`)
  await expect(acceso.getByText(emailNuevo, { exact: true })).toBeVisible()
  expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  const auth = await invitacion.admin.auth.admin.getUserById(invitacion.id)
  expect(auth.data.user?.email).toBe(emailNuevo)
  expect(auth.data.user?.last_sign_in_at).toBeFalsy()
  const anterior = await invitacion.anon.auth.verifyOtp({ token_hash: invitacion.token, type: 'invite' })
  expect(anterior.error?.code).toBe('otp_expired')
  expect(anterior.data.session).toBeNull()
})

accesoTest('el servidor rechaza cambios y reenvíos desde un modal que quedó abierto después de la activación', async ({ comoAdmin, invitacion }) => {
  await comoAdmin.goto('/dashboard/config')
  const editor = await abrirEditor(comoAdmin, invitacion.name)
  await expect(editor.getByText('Pendiente de activar')).toBeVisible()

  const activacion = await invitacion.anon.auth.verifyOtp({ token_hash: invitacion.token, type: 'invite' })
  expect(activacion.error).toBeNull()
  expect(activacion.data.session).toBeTruthy()

  await editor.getByRole('button', { name: 'Reenviar invitación', exact: true }).click()
  await expect(editor.getByRole('alert')).toHaveText(ACTIVATED_ERROR)
  const emailNuevo = `activado-${randomUUID()}@e2e.test`
  await editor.getByRole('textbox', { name: 'Correo nuevo' }).fill(emailNuevo)
  confirmarCambio(comoAdmin, emailNuevo)
  await editor.getByRole('button', { name: 'Cambiar correo y reenviar invitación' }).click()
  await expect(editor.getByRole('alert')).toHaveText(ACTIVATED_ERROR)

  await editor.getByRole('button', { name: 'Cancelar' }).click()
  await abrirEditor(comoAdmin, invitacion.name)
  await expect(editor.getByText('Cuenta activada')).toBeVisible()
  await expect(editor.getByText(invitacion.email, { exact: true })).toBeVisible()
  await expect(editor.getByRole('textbox', { name: 'Correo nuevo' })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'Reenviar invitación', exact: true })).toHaveCount(0)
})

accesoTest('muestra un error claro cuando el correo pertenece a otra cuenta', async ({ comoAdmin, invitacion }) => {
  await comoAdmin.goto('/dashboard/config')
  const editor = await abrirEditor(comoAdmin, invitacion.name)
  const emailExistente = USUARIOS_E2E.admin
  await editor.getByRole('textbox', { name: 'Correo nuevo' }).fill(emailExistente)
  confirmarCambio(comoAdmin, emailExistente)
  await editor.getByRole('button', { name: 'Cambiar correo y reenviar invitación' }).click()
  await expect(editor.getByRole('alert')).toHaveText('Ese correo ya está registrado en el sistema.')
  await expect(editor.getByText(invitacion.email, { exact: true })).toBeVisible()
  const auth = await invitacion.admin.auth.admin.getUserById(invitacion.id)
  expect(auth.data.user?.email).toBe(invitacion.email)
})
