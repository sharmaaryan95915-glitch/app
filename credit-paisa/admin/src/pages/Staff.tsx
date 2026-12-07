import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, KeyRound, Minus, PhoneCall, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'

import { Avatar, Badge, Button, Card, CardHeader, ErrorBanner, Field, Input, Loading, Modal, PageHeader, Select, Switch, Table, Td, Th, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { LANGUAGES, languageLabel, PERMISSIONS, roleLabel, ROLES } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Role, Staff as StaffMember } from '../lib/types'

interface StaffResponse {
  staff: StaffMember[]
  roles: Role[]
  role_permissions: Record<string, string[]>
}

/** 12 characters from an unambiguous alphabet, for a temporary password to share in person. */
function tempPassword(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint32Array(12))
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export default function Staff() {
  const { session } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffResponse>('/staff') })
  const [adding, setAdding] = useState(false)
  const [resetFor, setResetFor] = useState<StaffMember | null>(null)
  const [callingFor, setCallingFor] = useState<StaffMember | null>(null)
  const isSuper = session?.staff.role === 'super_admin'

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.patch<{ staff: StaffMember }>(`/staff/${id}`, body),
    onSuccess: (r, v) => {
      toast(v.body.is_active === false ? `${r.staff.name} can no longer sign in` : v.body.is_active ? `${r.staff.name} can sign in again` : `${r.staff.name} updated`)
      void qc.invalidateQueries({ queryKey: ['staff'] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const header = (
    <PageHeader
      title="Staff & roles"
      subtitle="Who can sign in to this console and what each role can do. Changes take effect at their next action."
      actions={
        <Button variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>
          Add staff member
        </Button>
      }
    />
  )
  if (q.isPending)
    return (
      <>
        {header}
        <Loading />
      </>
    )
  if (q.isError)
    return (
      <>
        {header}
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const { staff, roles, role_permissions } = q.data
  const roleOptions = roles.filter((r) => isSuper || r !== 'super_admin').map((r) => ({ value: r, label: roleLabel(r) }))

  return (
    <>
      {header}
      <Card className="mb-5">
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Tele-calling</Th>
              <Th>Can sign in</Th>
              <Th>Last sign-in</Th>
              <Th>Added</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => {
              const me = s.id === session?.staff.id
              const locked = s.role === 'super_admin' && !isSuper
              return (
                <tr key={s.id} className={s.is_active ? '' : 'bg-page/60'}>
                  <Td>
                    <span className="flex items-center gap-3">
                      <Avatar name={s.name} size={34} />
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {s.name} {me ? <Badge tone="ink">You</Badge> : null}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted">{s.email}</span>
                      </span>
                    </span>
                  </Td>
                  <Td className="w-64 min-w-48">
                    {locked || me ? (
                      <span className="font-medium">{roleLabel(s.role)}</span>
                    ) : (
                      <Select aria-label={`Role for ${s.name}`} value={s.role} onChange={(e) => update.mutate({ id: s.id, body: { role: e.target.value } })} options={roleOptions} disabled={update.isPending} className="min-w-44" />
                    )}
                  </Td>
                  <Td className="w-56">
                    {s.works_leads ? (
                      <>
                        <span className="block text-[13px]">{s.languages.length ? s.languages.map(languageLabel).join(', ') : 'Any language'}</span>
                        <span className="tnum block text-[12px] whitespace-nowrap text-muted">
                          {s.daily_lead_cap}/day · {s.max_uncontacted} uncalled at a time
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td>
                    <Switch
                      checked={s.is_active}
                      onChange={(on) => update.mutate({ id: s.id, body: { is_active: on } })}
                      label={`${s.name} can sign in`}
                      disabled={me || locked || update.isPending}
                    />
                  </Td>
                  <Td>
                    <Time iso={s.last_login_at} relative className="text-muted" />
                  </Td>
                  <Td>
                    <Time iso={s.created_at} className="text-muted" />
                  </Td>
                  <Td align="right">
                    <span className="flex flex-wrap justify-end gap-1">
                      {s.works_leads ? (
                        <Button size="sm" variant="ghost" icon={PhoneCall} onClick={() => setCallingFor(s)}>
                          Tele-calling
                        </Button>
                      ) : null}
                      {!locked ? (
                        <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setResetFor(s)}>
                          Reset password
                        </Button>
                      ) : null}
                    </span>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      </Card>

      <Card>
        <CardHeader icon={ShieldCheck} title="What each role can do" subtitle="Roles are fixed in the server so they can't drift. Ask engineering to change one." />
        <Table className="border-t border-line">
          <thead>
            <tr>
              <Th>Permission</Th>
              {roles.map((r) => (
                <Th key={r} align="center">
                  {roleLabel(r)}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(PERMISSIONS).map(([perm, label]) => (
              <tr key={perm}>
                <Td>{label}</Td>
                {roles.map((r) => {
                  const on = role_permissions[r]?.includes(perm)
                  return (
                    <Td key={r} align="center">
                      {on ? <Check size={17} className="mx-auto text-good" aria-label="Yes" /> : <Minus size={15} className="mx-auto text-line-strong" aria-label="No" />}
                    </Td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </Table>
        <div className="grid gap-x-6 gap-y-2 border-t border-line px-5 py-4 text-[12.5px] text-muted sm:grid-cols-2 xl:grid-cols-3">
          {roles.map((r) => (
            <p key={r}>
              <span className="font-semibold text-text">{roleLabel(r)}:</span> {ROLES[r]?.blurb}
            </p>
          ))}
        </div>
      </Card>

      {adding ? <AddStaff roleOptions={roleOptions} onClose={() => setAdding(false)} /> : null}
      {callingFor ? <Telecalling member={callingFor} onClose={() => setCallingFor(null)} /> : null}
      {resetFor ? <ResetPassword member={resetFor} onClose={() => setResetFor(null)} /> : null}
    </>
  )
}

function AddStaff({ roleOptions, onClose }: { roleOptions: { value: string; label: string }[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({ name: '', email: '', role: 'support_agent', password: tempPassword() })
  const save = useMutation({
    mutationFn: () => api.post<{ staff: StaffMember }>('/staff', form),
    onSuccess: (r) => {
      toast(`${r.staff.name} added. Share the temporary password in person.`)
      void qc.invalidateQueries({ queryKey: ['staff'] })
      onClose()
    },
  })
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a staff member"
      subtitle="They sign in with their work email and this temporary password."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={UserPlus} loading={save.isPending} disabled={form.name.trim().length < 2 || !form.email.includes('@') || form.password.length < 8} onClick={() => save.mutate()}>
            Add
          </Button>
        </>
      }
    >
      {save.isError ? <ErrorBanner error={save.error} className="mb-4" /> : null}
      <div className="flex flex-col gap-4">
        <Field label="Full name" htmlFor="s-name">
          <Input id="s-name" value={form.name} onChange={set('name')} autoFocus />
        </Field>
        <Field label="Work email" htmlFor="s-email">
          <Input id="s-email" type="email" value={form.email} onChange={set('email')} placeholder="name@creditpaisa.in" />
        </Field>
        <Field label="Role" htmlFor="s-role" hint={ROLES[form.role]?.blurb}>
          <Select id="s-role" value={form.role} onChange={set('role')} options={roleOptions} />
        </Field>
        <Field label="Temporary password" htmlFor="s-password" hint="At least 8 characters. Ask them to keep it private.">
          <div className="flex gap-2">
            <Input id="s-password" value={form.password} onChange={set('password')} className="tnum flex-1 font-mono" />
            <Button onClick={() => setForm((f) => ({ ...f, password: tempPassword() }))}>New</Button>
          </div>
        </Field>
      </div>
    </Modal>
  )
}

function ResetPassword({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const [password, setPassword] = useState(tempPassword)
  const save = useMutation({
    mutationFn: () => api.patch(`/staff/${member.id}`, { password }),
    onSuccess: () => {
      toast(`Password reset for ${member.name}`)
      onClose()
    },
  })
  return (
    <Modal
      open
      onClose={onClose}
      title={`Reset password for ${member.name}`}
      subtitle="The old password stops working for new sign-ins. To lock someone out now, turn off “Can sign in”."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={KeyRound} loading={save.isPending} disabled={password.length < 8} onClick={() => save.mutate()}>
            Reset password
          </Button>
        </>
      }
    >
      {save.isError ? <ErrorBanner error={save.error} className="mb-4" /> : null}
      <Field label="New temporary password" htmlFor="r-password" hint="Share it in person or on a call, never by email.">
        <div className="flex gap-2">
          <Input id="r-password" value={password} onChange={(e) => setPassword(e.target.value)} className="tnum flex-1 font-mono" />
          <Button onClick={() => setPassword(tempPassword())}>New</Button>
        </div>
      </Field>
      <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted">
        <Users size={14} aria-hidden /> The reset is recorded in the audit log.
      </p>
    </Modal>
  )
}

/** Tele-calling settings for one agent: the languages they can hold a call in, and the two caps the
 *  assignment engine obeys when it hands out leads. */
function Telecalling({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const qc = useQueryClient()
  const [languages, setLanguages] = useState<string[]>(member.languages)
  const [daily, setDaily] = useState(String(member.daily_lead_cap))
  const [uncontacted, setUncontacted] = useState(String(member.max_uncontacted))
  const save = useMutation({
    mutationFn: () =>
      api.patch<{ staff: StaffMember }>(`/staff/${member.id}`, {
        languages,
        daily_lead_cap: Number(daily),
        max_uncontacted: Number(uncontacted),
      }),
    onSuccess: () => {
      toast(`Tele-calling settings saved for ${member.name}`)
      void qc.invalidateQueries({ queryKey: ['staff'] })
      void qc.invalidateQueries({ queryKey: ['lead-board'] })
      onClose()
    },
  })
  const toggle = (code: string) => setLanguages((l) => (l.includes(code) ? l.filter((c) => c !== code) : [...l, code]))
  const dailyNum = Number(daily)
  const unNum = Number(uncontacted)
  const valid = Number.isInteger(dailyNum) && dailyNum >= 1 && dailyNum <= 500 && Number.isInteger(unNum) && unNum >= 1 && unNum <= 100

  return (
    <Modal
      open
      onClose={onClose}
      title={`Tele-calling for ${member.name}`}
      subtitle="How many leads the system may hand this agent, and which languages they can take."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={PhoneCall} loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      {save.isError ? <ErrorBanner error={save.error} className="mb-4" /> : null}
      <div className="flex flex-col gap-4">
        <Field
          label="Languages they can hold a call in"
          hint={languages.length ? 'Leads in these languages reach them first.' : 'None picked — they can be given a lead in any language.'}
        >
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(LANGUAGES).map((code) => {
              const on = languages.includes(code)
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(code)}
                  className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${
                    on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-muted hover:border-line-strong hover:text-text'
                  }`}
                >
                  {languageLabel(code)}
                </button>
              )
            })}
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Leads a day" htmlFor="t-daily" hint="Nothing new after this many today. 100 is the usual.">
            <Input id="t-daily" type="number" min={1} max={500} value={daily} onChange={(e) => setDaily(e.target.value)} className="tnum" />
          </Field>
          <Field label="Uncalled leads at once" htmlFor="t-un" hint="Hold off while this many of theirs are still uncalled.">
            <Input id="t-un" type="number" min={1} max={100} value={uncontacted} onChange={(e) => setUncontacted(e.target.value)} className="tnum" />
          </Field>
        </div>
        <p className="flex items-start gap-1.5 text-[12.5px] text-muted">
          <PhoneCall size={14} className="mt-0.5 shrink-0" aria-hidden /> The agent sets their own Available / On a break status on the My calls page. These
          caps only apply while they are available.
        </p>
      </div>
    </Modal>
  )
}
