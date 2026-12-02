import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changeMemberEmail, getMemberAccess, resendMemberInvite } from '@/app/dashboard/config/member-actions'

const { requireOrgAdmin, createAdminClient, revalidatePath, resendUserInvite } = vi.hoisted(() => ({
  requireOrgAdmin: vi.fn(),
  createAdminClient: vi.fn(),
  revalidatePath: vi.fn(),
  resendUserInvite: vi.fn(),
}))

vi.mock('@/utils/auth-guard', () => ({ requireOrgAdmin }))
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient }))
vi.mock('@/utils/provisioning', () => ({ resendUserInvite }))
vi.mock('next/cache', () => ({ revalidatePath }))

const memberId = 'member-id'
const currentEmail = 'original@example.com'
const activatedError = 'Este miembro ya activó su cuenta. Para cambiarle el correo, dale de baja y crea una cuenta nueva.'
const member = { is_active: true, activation_change_started_at: null, first_name: 'Ana', role: 'DOCTOR' }
const getUserById = vi.fn()
const updateUserById = vi.fn()
const listUsers = vi.fn()
const maybeSingle = vi.fn()
const eq = vi.fn().mockReturnThis()
const select = vi.fn(() => ({ eq, maybeSingle }))

beforeEach(() => {
  vi.resetAllMocks()
  eq.mockReturnThis()
  select.mockReturnValue({ eq, maybeSingle })
  requireOrgAdmin.mockResolvedValue({ user: { id: 'admin-id' }, clinicId: 'clinic-id', clinicName: 'Clínica' })
  maybeSingle.mockResolvedValue({ data: member, error: null })
  getUserById.mockResolvedValue({ data: { user: { id: memberId, email: currentEmail } }, error: null })
  updateUserById.mockResolvedValue({ error: null })
  resendUserInvite.mockResolvedValue({})
  createAdminClient.mockReturnValue({ from: vi.fn(() => ({ select })), auth: { admin: { getUserById, updateUserById, listUsers } } })
})

describe('Correo de acceso de miembros', () => {
  it('lee el correo de Auth solo para miembros de la clínica', async () => {
    await expect(getMemberAccess(memberId)).resolves.toEqual({ email: currentEmail, activated: false })
    expect(eq).toHaveBeenCalledWith('clinic_id', 'clinic-id')
    expect(getUserById).toHaveBeenCalledWith(memberId)
    maybeSingle.mockResolvedValue({ data: null, error: null })
    await expect(getMemberAccess('otra-clinica')).resolves.toHaveProperty('error')
    expect(getUserById).toHaveBeenCalledTimes(1)
  })

  it.each(['', 'correo-malo', 'a b@example.com', 'dos@@example.com', 'a@example', 'a'.repeat(255) + '@example.com'])(
    'rechaza el correo inválido %s',
    async email => {
      await expect(changeMemberEmail(memberId, email)).resolves.toEqual({ error: 'Ingresa un correo electrónico válido.' })
      expect(updateUserById).not.toHaveBeenCalled()
      expect(resendUserInvite).not.toHaveBeenCalled()
    },
  )

  it('rechaza el correo actual aunque cambien las mayúsculas y los espacios', async () => {
    await expect(changeMemberEmail(memberId, ' ORIGINAL@Example.com ')).resolves.toEqual({
      error: 'El correo nuevo debe ser distinto del actual.',
    })
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('normaliza, actualiza Auth y reenvía al correo nuevo', async () => {
    await expect(changeMemberEmail(memberId, ' Otra@Example.com ')).resolves.toHaveProperty('success', true)
    expect(updateUserById).toHaveBeenCalledWith(memberId, { email: 'otra@example.com', email_confirm: true })
    expect(resendUserInvite).toHaveBeenCalledWith({
      userId: memberId, email: 'otra@example.com', firstName: 'Ana', clinicName: 'Clínica', role: 'DOCTOR',
    })
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard/config')
  })

  it('conserva el cambio y permite reenviar si la entrega falla', async () => {
    resendUserInvite.mockResolvedValue({ error: 'detalle interno' })
    await expect(changeMemberEmail(memberId, 'otra@example.com')).resolves.toEqual({
      success: true, emailError: 'Se cambió el correo, pero no se pudo reenviar la invitación.',
    })
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard/config')
  })

  it('reenvía al correo actual sin modificarlo', async () => {
    await expect(resendMemberInvite(memberId)).resolves.toEqual({ success: true, email: currentEmail })
    expect(resendUserInvite).toHaveBeenCalledWith({
      userId: memberId, email: currentEmail, firstName: 'Ana', clinicName: 'Clínica', role: 'DOCTOR',
    })
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it.each([
    { code: 'email_exists', message: 'User already registered' },
    { code: 'unexpected_failure', message: 'Error updating user' },
  ])('devuelve un mensaje claro para correos duplicados (%s)', async error => {
    updateUserById.mockResolvedValue({ error })
    listUsers.mockResolvedValue({ data: { users: [{ id: 'otro', email: 'otra@example.com' }] }, error: null })
    await expect(changeMemberEmail(memberId, 'otra@example.com')).resolves.toEqual({
      error: 'Ese correo ya está registrado en el sistema.',
    })
    expect(resendUserInvite).not.toHaveBeenCalled()
  })

  describe.each([
    { name: 'cambio', run: (id: string) => changeMemberEmail(id, 'otra@example.com') },
    { name: 'reenvío', run: resendMemberInvite },
  ])('$name', ({ run }) => {
    it('rechaza a quien carece de autorización', async () => {
      requireOrgAdmin.mockResolvedValue(null)
      await expect(run(memberId)).resolves.toHaveProperty('error')
      expect(createAdminClient).not.toHaveBeenCalled()
    })

    it('rechaza a un miembro de otra clínica', async () => {
      maybeSingle.mockResolvedValue({ data: null, error: null })
      await expect(run(memberId)).resolves.toHaveProperty('error')
      expect(getUserById).not.toHaveBeenCalled()
    })

    it('rechaza operar sobre la cuenta propia o un miembro dado de baja', async () => {
      await expect(run('admin-id')).resolves.toHaveProperty('error')
      maybeSingle.mockResolvedValue({ data: { ...member, is_active: false }, error: null })
      await expect(run(memberId)).resolves.toEqual({ error: 'Este miembro está dado de baja.' })
      expect(getUserById).not.toHaveBeenCalled()
    })

    it('rechaza a un miembro que ya activó su cuenta', async () => {
      getUserById.mockResolvedValue({ data: { user: { email: currentEmail, last_sign_in_at: '2026-12-01T12:00:00Z' } } })
      await expect(run(memberId)).resolves.toEqual({ error: activatedError })
      await expect(getMemberAccess(memberId)).resolves.toEqual({ email: currentEmail, activated: true })
      expect(updateUserById).not.toHaveBeenCalled()
      expect(resendUserInvite).not.toHaveBeenCalled()
    })
  })
})
