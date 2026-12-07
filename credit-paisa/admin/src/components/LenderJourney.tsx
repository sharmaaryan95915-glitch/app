import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleSlash, ExternalLink, Landmark, Link2, Plus, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { inr } from '../lib/format'
import { clickSource, clickStatus, LENDER_STEP_KINDS, lenderStepStatus } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Click, LenderStep } from '../lib/types'
import { LenderName } from './bits'
import { Badge, Button, Card, CardHeader, Checkbox, CopyButton, Field, Input, Modal, Notice, StatusBadge, Textarea, Time } from './ui'

/**
 * What ops does after a lender approves.
 *
 * Most lenders here have no partner API for their journey links: KYC, video KYC, e-NACH and
 * the agreement arrive by email or sit in the lender's portal. So this is where those links
 * are pasted against the lead. The customer then sees exactly what is pending inside the app,
 * in their own language, and gets one message listing it. A lender that does have an API
 * pushes the same rows through the postback and they appear here marked "Lender API".
 */
export function LenderJourney({ clicks, appId }: { clicks: Click[]; appId: string }) {
  const { can } = useAuth()
  const editable = can('applications:write')
  return (
    <Card>
      <CardHeader
        icon={Landmark}
        title="Lender journey"
        subtitle="Where each lender took the application, and the KYC / NACH / agreement links it sent for the customer to finish"
      />
      <div className="flex flex-col gap-4 border-t border-line p-5">
        {clicks.map((k) => (
          <LenderBlock key={k.id} click={k} appId={appId} editable={editable} />
        ))}
      </div>
    </Card>
  )
}

function LenderBlock({ click, appId, editable }: { click: Click; appId: string; editable: boolean }) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const steps = click.steps ?? []
  const pending = steps.filter((s) => s.status === 'pending' || s.status === 'opened')
  const refresh = () => qc.invalidateQueries({ queryKey: ['application', appId] })

  const notify = useMutation({
    mutationFn: () => api.post(`/clicks/${click.id}/steps/notify`, {}),
    onSuccess: () => {
      toast('Reminder sent to the customer', 'good')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  return (
    <div className="rounded-xl border border-line">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <LenderName lender={click.lender} sub={<>Went across <Time iso={click.created_at} relative /> · {clickSource(click.status_source)}</>} />
        </div>
        <span className="tnum text-[14px] font-semibold">{inr(click.disbursed_amount ?? click.amount)}</span>
        <StatusBadge value={clickStatus(click.status)} />
      </div>

      {steps.length ? (
        <ul className="border-t border-line">
          {steps.map((s) => (
            <StepRow key={s.id} step={s} appId={appId} editable={editable} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-4 py-3 text-[13px] text-muted">
          No journey links yet. When {click.lender?.name ?? 'the lender'} sends its KYC, NACH or agreement links, paste them here and the
          customer sees them in the app.
        </p>
      )}

      {editable ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <Button size="sm" icon={Plus} variant="ink" onClick={() => setAdding(true)}>
            {steps.length ? 'Add or update links' : 'Add the lender’s links'}
          </Button>
          {pending.length ? (
            <Button size="sm" icon={Send} loading={notify.isPending} onClick={() => notify.mutate()}>
              Remind the customer
            </Button>
          ) : null}
          {pending.length ? (
            <span className="text-[12.5px] text-muted">
              {pending.length} pending with the customer
              {pending[0].reminders ? ` · ${pending[0].reminders} reminder${pending[0].reminders > 1 ? 's' : ''} sent` : ''}
            </span>
          ) : null}
        </div>
      ) : null}

      <AddStepsModal open={adding} onClose={() => setAdding(false)} click={click} appId={appId} />
    </div>
  )
}

function StepRow({ step, appId, editable }: { step: LenderStep; appId: string; editable: boolean }) {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['application', appId] })
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch(`/lender-steps/${step.id}`, body),
    onSuccess: () => refresh(),
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/lender-steps/${step.id}`),
    onSuccess: () => {
      toast('Step removed')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const done = step.status === 'done' || step.status === 'not_needed'
  return (
    <li className="border-b border-line px-4 py-2.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={`text-[13.5px] font-semibold ${done ? 'text-muted line-through' : ''}`}>{step.title}</span>
        <StatusBadge value={lenderStepStatus(step.status)} />
        {step.source === 'postback' ? <Badge tone="info">Lender API</Badge> : null}
        {step.url ? (
          <span className="flex min-w-0 items-center gap-1">
            <a
              href={step.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[12.5px] text-ink underline underline-offset-2"
            >
              <ExternalLink size={13} aria-hidden /> Lender link
            </a>
            <CopyButton text={step.url} label="Copy" />
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
            <Link2 size={13} aria-hidden /> No link — the lender contacts the customer
          </span>
        )}
        <span className="ml-auto text-[12px] text-muted">
          {step.completed_at ? <>Finished <Time iso={step.completed_at} relative /></> : step.opened_at ? <>Opened <Time iso={step.opened_at} relative /></> : null}
        </span>
      </div>
      {step.instructions ? <p className="mt-1 text-[12.5px] text-muted">{step.instructions}</p> : null}
      {editable && !done ? (
        <div className="mt-1 flex gap-1">
          <Button size="sm" variant="ghost" icon={Check} loading={patch.isPending} onClick={() => patch.mutate({ status: 'done' })}>
            Mark done
          </Button>
          <Button size="sm" variant="ghost" icon={CircleSlash} onClick={() => patch.mutate({ status: 'not_needed' })}>
            Not needed
          </Button>
          <Button size="sm" variant="ghost" icon={Trash2} loading={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </div>
      ) : null}
    </li>
  )
}

function AddStepsModal({ open, onClose, click, appId }: { open: boolean; onClose: () => void; click: Click; appId: string }) {
  const qc = useQueryClient()
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [instructions, setInstructions] = useState('')
  const [notify, setNotify] = useState(true)

  const filled = LENDER_STEP_KINDS.filter((k) => (urls[k.value] ?? '').trim())
  const save = useMutation({
    mutationFn: () =>
      api.post<{ steps: LenderStep[]; notified: { channel: string; status: string }[] }>(`/clicks/${click.id}/steps`, {
        tasks: filled.map((k) => ({
          kind: k.value,
          url: urls[k.value].trim(),
          instructions: instructions.trim() || null,
        })),
        notify,
      }),
    onSuccess: (res) => {
      const sent = res.notified.filter((n) => n.status === 'sent').map((n) => n.channel)
      toast(sent.length ? `Saved. Customer told on ${sent.join(', ')}.` : 'Saved. The customer sees it in the app.', 'good')
      setUrls({})
      setInstructions('')
      qc.invalidateQueries({ queryKey: ['application', appId] })
      onClose()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={`Links from ${click.lender?.name ?? 'the lender'}`}
      subtitle="Paste only the links the lender actually sent. Leave the rest blank — blank rows are ignored."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="ink" icon={Send} loading={save.isPending} disabled={!filled.length} onClick={() => save.mutate()}>
            {notify ? `Save & tell the customer${filled.length ? ` (${filled.length})` : ''}` : 'Save'}
          </Button>
        </>
      }
    >
      <Notice tone="info">
        The customer gets one message listing everything pending, not one per link. Each link we send is tracked, so you can see who opened
        what. A step the customer already finished is never reopened.
      </Notice>
      <div className="mt-4 flex flex-col gap-3">
        {LENDER_STEP_KINDS.map((k) => (
          <Field key={k.value} label={k.label} hint={k.hint} htmlFor={`url-${k.value}`}>
            <Input
              id={`url-${k.value}`}
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={urls[k.value] ?? ''}
              onChange={(e) => setUrls((u) => ({ ...u, [k.value]: e.target.value }))}
            />
          </Field>
        ))}
        <Field label="Note for the customer" optional hint="Shown under every step added now — e.g. “Keep your Aadhaar-linked phone with you.”">
          <Textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </Field>
        <Checkbox
          checked={notify}
          onChange={setNotify}
          label="Tell the customer now"
          description="Sends one message on every channel that is reachable and switched on in Integrations."
        />
      </div>
    </Modal>
  )
}
