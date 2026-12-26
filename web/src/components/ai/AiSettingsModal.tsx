// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button, Modal } from '@heroui/react'
import { Bot } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGUAGES, toLanguage } from '../../i18n'
import { endpointSettings, isLocal, type AiSettings, type EndpointSettings } from '../../lib/aiSettings'
import type { AiEndpoint } from '../../lib/portal'
import { AiError, listModels } from '../../services/aiChat'

/** Same look as the sign-in window. */
const FIELD_CLASS =
  'w-full px-3 py-2 rounded border border-border bg-surface font-mono text-sm focus:outline-none focus:ring-1 focus:ring-primary'

/** Properties of {@link EndpointForm}. */
interface EndpointFormProps {
  endpoint: AiEndpoint
  value: EndpointSettings
  onChange: (value: EndpointSettings) => void
}

/** Key and models of one service. */
function EndpointForm({ endpoint, value, onChange }: EndpointFormProps) {
  // The texts of the failures are shared with the bar of the assistant.
  const { t } = useTranslation()
  // Names given by the service, `null` until the reader asks for them.
  const [available, setAvailable] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Asks the service for its models, rather than letting the reader guess their names. */
  async function findModels() {
    // A new try must not show the former failure.
    setError(null)
    try {
      // It also proves that the key works, before the first document is sent.
      setAvailable(await listModels(endpoint, value.apiKey))
    } catch (failure) {
      // Any other failure means that the answer was not in the expected form.
      setError(t(`ai.errors.${failure instanceof AiError ? failure.failure : 'server'}`))
    }
  }

  return (
    // A group with a name: screen readers then tell to which service a field belongs.
    <fieldset className="border border-border rounded p-3 space-y-2">
      <legend className="section-title px-1">{endpoint.name}</legend>
      {/* The exact address: the reader must know who receives the documents. */}
      <p className="text-xs font-mono text-ink-600">{endpoint.url}</p>
      <label className="block space-y-1 text-xs">
        {/* A gateway on this computer can ask for one too. */}
        <span>{t(isLocal(endpoint.url) ? 'ai.key_optional' : 'ai.key')}</span>
        {/* Not the key of this site: password managers must not mix them. */}
        <input type="password" autoComplete="off" value={value.apiKey} className={FIELD_CLASS}
          onChange={(event) => onChange({ ...value, apiKey: event.target.value.trim() })} />
      </label>
      <label className="block space-y-1 text-xs">
        <span>{t('ai.models')}</span>
        {/* Free text, as some services have models that they do not list. */}
        <textarea rows={2} value={value.models.join('\n')} className={FIELD_CLASS}
          onChange={(event) => onChange({ ...value, models: event.target.value.split('\n') })} />
      </label>
      {/* The button is replaced by its result: asking twice gives the same list. */}
      {available ? (
        <select aria-label={t('ai.add_model')} value="" className={FIELD_CLASS}
          onChange={(event) => onChange({ ...value, models: [...new Set([...value.models.filter(Boolean), event.target.value])] })}>
          {/* Always selected, so that the list works as a button that adds a line above. */}
          <option value="" disabled>{t('ai.add_model')}</option>
          {available.map((model) => <option key={model}>{model}</option>)}
        </select>
      ) : (
        <Button size="sm" variant="outline" onPress={() => void findModels()}>{t('ai.find_models')}</Button>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </fieldset>
  )
}

/**
 * Choice to send private documents without being asked each time.
 *
 * Turning it on needs a second step, with the consequences written in every language: the
 * language of the interface may have been chosen by someone else on a shared computer.
 */
function SkipWarning({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  const { t, i18n } = useTranslation()
  const [isAsking, setAsking] = useState(false)
  const current = toLanguage(i18n.language)
  // It opens below the visible part of the window: without this, the reader would believe that the
  // box does not work. Always the same function, so that it only runs when the text appears.
  const reveal = useCallback((element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' }), [])
  // The language in use comes first.
  const codes = [current, ...LANGUAGES.map(({ code }) => code).filter((code) => code !== current)]
  return (
    <div className="mt-4 space-y-2">
      <label className="flex items-start gap-2 text-sm">
        {/* Stays empty until the warning is accepted. Turning it off is immediate. */}
        <input type="checkbox" checked={value} className="mt-1" onChange={() => { if (value) onChange(false); else setAsking(true) }} />
        <span>{t('ai.skip_warning')}</span>
      </label>
      {isAsking && (
        <div role="alert" ref={reveal} className="border border-red-700 rounded p-3 space-y-2 text-xs">
          {codes.map((code) => <p key={code} lang={code}>{i18n.getFixedT(code)('ai.skip_warning_risks')}</p>)}
          <div className="flex gap-2">
            <button type="button" className="ai-button" onClick={() => { onChange(true); setAsking(false) }}>{t('ai.skip_warning_accept')}</button>
            <button type="button" className="ai-button" onClick={() => setAsking(false)}>{t('ai.cancel')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Properties of {@link AiSettingsModal}. */
interface AiSettingsModalProps {
  endpoints: AiEndpoint[]
  /** Settings in use, shown when the window opens. */
  settings: AiSettings
  /** Called with the new settings, which the parent keeps, or with nothing when cancelled. */
  onClose: (settings?: AiSettings) => void
}

/** Window in which the reader enters their own keys and models. */
export default function AiSettingsModal({ endpoints, settings, onClose }: AiSettingsModalProps) {
  const { t } = useTranslation()
  // A copy, so that closing the window changes nothing.
  const [draft, setDraft] = useState(settings)

  /** Same settings, without the empty lines left in the lists of models. */
  function cleaned(): AiSettings {
    // Removed only now: an empty line is normal while the reader is typing.
    const entries = Object.entries(draft.endpoints).map(([url, { apiKey, models }]) =>
      [url, { apiKey, models: models.map((model) => model.trim()).filter(Boolean) }] as const)
    return { ...draft, endpoints: Object.fromEntries(entries) }
  }

  return (
    // Always open: the parent creates this component only when it is needed.
    <Modal.Backdrop isOpen onOpenChange={() => onClose()}>
      <Modal.Container placement="center">
        <Modal.Dialog className="sm:max-w-lg w-full">
          <Modal.CloseTrigger aria-label={t('auth.close')} />
          <Modal.Header>
            <Modal.Icon className="bg-primary/10 text-primary"><Bot className="size-5" /></Modal.Icon>
            <Modal.Heading>{t('ai.settings')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {/* Said before the key is typed, not after. */}
            <p className="text-sm mb-4">{t('ai.settings_note')}</p>
            <div className="space-y-4">
              {/* In the order of `portal.yaml`, chosen by the publisher. */}
              {endpoints.map((endpoint) => (
                <EndpointForm key={endpoint.url} endpoint={endpoint} value={endpointSettings(draft, endpoint)}
                  onChange={(value) => setDraft({ ...draft, endpoints: { ...draft.endpoints, [endpoint.url]: value } })} />
              ))}
            </div>
            <SkipWarning value={draft.skipWarning ?? false} onChange={(skipWarning) => setDraft({ ...draft, skipWarning })} />
          </Modal.Body>
          <Modal.Footer>
            {/* Useful on a shared computer, where nothing else erases them. The agreement to send
                without asking goes away too: it belonged to the same person. */}
            <Button variant="outline" onPress={() => onClose({ endpoints: {} })}>{t('ai.forget')}</Button>
            <Button onPress={() => onClose(cleaned())}>{t('ai.save')}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
