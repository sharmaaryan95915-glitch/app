import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, Ban, Bot, FileText, Headset, Megaphone, ShieldCheck, Smartphone, Trash, UserCheck, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'

import { LinkRow } from '../components/bits'
import { Avatar, Badge, Button, Card, CardHeader, ErrorBanner, KeyValues, Loading, Meter, Modal, Notice, PageHeader, RowLink, StatusBadge, Table, Td, Th, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateOnly, dateTime, inr, relTime } from '../lib/format'
import { appStatus, channelLabel, consentLabel, convStatus, KYC_LABELS, KYC_STATUS, languageLabel, platformLabel, purposeLabel, stepLabel, ticketCategory, ticketStatus } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Application, Conversation, Customer, Ticket } from '../lib/types'

interface Device {
  platform: string
  app_version: string | null
  device_model: string | null
  first_open_at: string
  last_open_at: string
  open_count: number
  utm_source: string | null
}

interface Detail {
  customer: Customer
  applications: Application[]
  tickets: Ticket[]
  conversations: Conversation[]
  devices: Device[]
}

export default function CustomerDetail() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['customer', id], queryFn: () => api.get<Detail>(`/customers/${id}`) })
  const [confirm, setConfirm] = useState(false)
  const setStatus = useMutation({
    mutationFn: (status: 'active' | 'blocked') => api.patch<{ customer: Customer }>(`/customers/${id}`, { status }),
    onSuccess: (r) => {
      toast(r.customer.status === 'blocked' ? 'Customer blocked' : 'Customer unblocked')
      setConfirm(false)
      void qc.invalidateQueries({ queryKey: ['customer', id] })
      void qc.invalidateQueries({ queryKey: ['customers'] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const back = { to: '/customers', label: 'Customers' }
  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <>
        <PageHeader back={back} title="Customer" />
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const { customer: c, applications, tickets, conversations, devices } = q.data
  const name = c.name || (c.is_guest ? 'Guest customer' : 'No name yet')
  const blocked = c.status === 'blocked'
  const consents = Object.entries(c.consents ?? {})
  const kycRows = Object.entries(c.kyc ?? {})
  const acquisition = Object.entries(c.acquisition ?? {})

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Avatar name={name} size={40} />
            {name}
            {c.is_guest ? <Badge>Guest</Badge> : <Badge tone="ink">Signed in</Badge>}
            {blocked ? <Badge tone="critical">Blocked</Badge> : null}
          </span>
        }
        subtitle={`Customer since ${dateOnly(c.created_at)} · last seen ${relTime(c.last_seen_at)}`}
        actions={
          can('customers:write') ? (
            blocked ? (
              <Button icon={UserCheck} loading={setStatus.isPending} onClick={() => setStatus.mutate('active')}>
                Unblock
              </Button>
            ) : (
              <Button variant="danger" icon={Ban} onClick={() => setConfirm(true)}>
                Block customer
              </Button>
            )
          ) : null
        }
      />

      {c.deletion_requested_at ? (
        <Notice tone="serious" icon={Trash} className="mb-5">
          <strong>Asked to delete their data on {dateTime(c.deletion_requested_at)}.</strong> Erase personal data once no legal hold applies (for example
          records lenders or RBI rules require us to keep), then confirm to the customer. Log the outcome in a support ticket.
        </Notice>
      ) : null}
      {blocked ? (
        <Notice tone="critical" icon={Ban} className="mb-5">
          Blocked: this customer cannot sign in or start new applications.
        </Notice>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader icon={FileText} title="Applications" subtitle={applications.length ? undefined : 'No applications yet'} />
            {applications.length ? (
              <Table className="border-t border-line">
                <thead>
                  <tr>
                    <Th>Application</Th>
                    <Th>Loan</Th>
                    <Th>Status</Th>
                    <Th>Progress</Th>
                    <Th>Applied by</Th>
                    <Th>Last active</Th>
                  </tr>
                </thead>
                <tbody>
                  {applications.map((a) => (
                    <RowLink key={a.id} to={`/applications/${a.id}`} label={`Open application ${a.ref_no}`}>
                      <Td>
                        <span className="block font-semibold text-ink">{a.ref_no}</span>
                        <Time iso={a.created_at} className="text-[12px] text-muted" />
                      </Td>
                      <Td>
                        <span className="block whitespace-nowrap">{purposeLabel(a.loan_purpose)}</span>
                        <span className="tnum text-[12px] text-muted">{a.loan_amount ? inr(a.loan_amount) : '—'}</span>
                      </Td>
                      <Td>
                        <StatusBadge value={appStatus(a.status)} />
                      </Td>
                      <Td className="min-w-32">
                        <span className="mb-1 block text-[12.5px] whitespace-nowrap text-muted">
                          {stepLabel(a.current_step)} · {a.progress_pct}%
                        </span>
                        <Meter pct={a.progress_pct} tone={a.progress_pct >= 100 ? 'good' : 'ink'} />
                      </Td>
                      <Td className="whitespace-nowrap text-muted">
                        {channelLabel(a.channel)} · {languageLabel(a.language)}
                      </Td>
                      <Td>
                        <Time iso={a.last_activity_at} relative className="text-muted" />
                      </Td>
                    </RowLink>
                  ))}
                </tbody>
              </Table>
            ) : null}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader icon={Headset} title="Support requests" subtitle={tickets.length ? undefined : 'None raised'} />
              {tickets.length ? (
                <ul className="border-t border-line pb-1">
                  {tickets.map((t) => (
                    <LinkRow
                      key={t.id}
                      to={`/tickets/${t.id}`}
                      title={t.subject}
                      meta={`${t.ref_no} · ${ticketCategory(t.category)} · ${dateOnly(t.created_at)}`}
                      badge={<StatusBadge value={ticketStatus(t.status)} />}
                    />
                  ))}
                </ul>
              ) : null}
            </Card>
            <Card>
              <CardHeader icon={Bot} title="Saathi conversations" subtitle={conversations.length ? undefined : 'None yet'} />
              {conversations.length ? (
                <ul className="border-t border-line pb-1">
                  {conversations.map((conv) => (
                    <LinkRow
                      key={conv.id}
                      to={`/conversations/${conv.id}`}
                      title={`${channelLabel(conv.channel)} · ${languageLabel(conv.language)}`}
                      meta={`${conv.message_count} messages · ${relTime(conv.last_message_at)}`}
                      badge={<StatusBadge value={convStatus(conv.status)} />}
                    />
                  ))}
                </ul>
              ) : null}
            </Card>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader icon={UserRound} title="Profile" />
            <div className="px-5 pb-5">
              <KeyValues
                items={[
                  ['Phone', c.phone ? <Contact text={c.phone} verified={c.phone_verified} /> : '—'],
                  ['Email', c.email ? <Contact text={c.email} verified={c.email_verified} /> : '—'],
                  ['App language', languageLabel(c.language)],
                  ['Location', [c.city, c.state].filter(Boolean).join(', ') || '—'],
                  ['Pincode', c.pincode ?? '—'],
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader icon={ShieldCheck} title="Consents" subtitle="What the customer agreed to, and when" />
            {consents.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {consents.map(([key, v]) => (
                  <li key={key} className="flex items-start justify-between gap-3 px-5 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium">{consentLabel(key)}</span>
                      <span className="block text-[12px] text-muted">
                        {v.at ? dateTime(v.at) : 'No date'}
                        {v.method ? ` · by ${v.method}` : ''}
                        {v.version ? ` · terms ${v.version}` : ''}
                      </span>
                    </span>
                    {v.granted ? <Badge tone="good">Yes</Badge> : <Badge>No</Badge>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">No consents recorded yet.</p>
            )}
          </Card>

          <Card>
            <CardHeader
              icon={BadgeCheck}
              title="Identity checks"
              subtitle="What the verification services came back with. Nothing here gates an application."
            />
            {kycRows.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {kycRows.map(([key, v]) => (
                  <li key={key} className="flex items-start justify-between gap-3 px-5 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium">{KYC_LABELS[key] ?? key}</span>
                      <span className="block text-[12px] text-muted">
                        {key === 'bureau'
                          ? [v.score ? `Score ${v.score}` : null, v.active_loans != null ? `${v.active_loans} live loans` : null, v.pulled_at ? dateTime(v.pulled_at) : null]
                              .filter(Boolean)
                              .join(' · ') || 'No figures returned'
                          : [v.number, v.name, v.ifsc, v.provider && v.provider !== 'console' ? `via ${v.provider}` : null, v.verified_at ? dateTime(v.verified_at) : v.at ? dateTime(v.at) : null]
                              .filter(Boolean)
                              .join(' · ')}
                      </span>
                      {v.reason ? <span className="block text-[12px] text-muted italic">{v.reason}</span> : null}
                    </span>
                    <Badge tone={v.status === 'verified' || v.status === 'pulled' ? 'good' : v.status === 'failed' ? 'warn' : 'neutral'}>
                      {KYC_STATUS[v.status] ?? v.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">
                Nothing checked yet. Connect PAN or Aadhaar in Integrations to fill customers' details in for them.
              </p>
            )}
          </Card>

          <Card>
            <CardHeader icon={Smartphone} title="Devices" subtitle={devices.length ? undefined : 'No app installs linked'} />
            {devices.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {devices.map((dv, i) => (
                  <li key={i} className="px-5 py-2.5 text-[13.5px]">
                    <span className="block font-medium">
                      {platformLabel(dv.platform)}
                      {dv.device_model ? ` · ${dv.device_model}` : ''}
                    </span>
                    <span className="block text-[12px] text-muted">
                      App {dv.app_version ?? '—'} · opened {dv.open_count} times · last {relTime(dv.last_open_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card>
            <CardHeader icon={Megaphone} title="Came from" />
            <div className="px-5 pb-5">
              {acquisition.length ? (
                <KeyValues items={acquisition.map(([k, v]) => [k.replace('utm_', '').replace(/^\w/, (x) => x.toUpperCase()), v])} />
              ) : (
                <p className="text-[13.5px] text-muted">Organic: no campaign link recorded.</p>
              )}
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Block this customer?"
        subtitle="They will be signed out and cannot sign in or start a new application until unblocked."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" icon={Ban} loading={setStatus.isPending} onClick={() => setStatus.mutate('blocked')}>
              Block customer
            </Button>
          </>
        }
      >
        <p className="text-[14px] text-muted">
          Use this for fraud or abuse only. To stop reminders, pause them on the application instead. The block is recorded in the audit log.
        </p>
      </Modal>
    </>
  )
}

function Contact({ text, verified }: { text: string; verified: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="tnum break-all">{text}</span>
      {verified ? <Badge tone="good">Verified</Badge> : <Badge>Not verified</Badge>}
    </span>
  )
}
