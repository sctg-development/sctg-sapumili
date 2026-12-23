// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button, Modal } from '@heroui/react'
import { KeyRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../context/AuthContext'

/** Prefix of AGE identities. Checking it catches a public key pasted by mistake. */
const KEY_PREFIX = 'AGE-SECRET-KEY-1'

/**
 * Key of a public demonstration, or `undefined` on a real site.
 *
 * It is written in the published code, therefore readable by everyone. It must only be
 * set by `npm run build:demo`, whose documents are invented.
 */
const DEMO_KEY = import.meta.env.VITE_DEMO_KEY as string | undefined

const INPUT_CLASS =
  'w-full px-3 py-2 rounded border border-border bg-surface font-mono text-sm focus:outline-none focus:ring-1 focus:ring-primary'

/**
 * Asks for the private key until the reader is signed in.
 *
 * There is no account and no server to check the key: a wrong one is only noticed when
 * the list of documents cannot be decrypted.
 */
export default function AuthModal() {
  const { t } = useTranslation()
  const { isAuthenticated, login } = useAuth()
  const [error, setError] = useState<string | null>(null)

  /** Checks the shape of the key, then opens the session. */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // The fields are read here instead of being kept in React state, so that the key
    // is not copied into the component at every keystroke.
    const { username, key: field } = event.currentTarget.elements as unknown as Record<'username' | 'key', HTMLInputElement>
    const key = field.value.trim()
    if (!key) return setError(t('auth.error_required'))
    if (!key.startsWith(KEY_PREFIX)) return setError(t('auth.error_format'))
    setError(null)
    login(username.value, key)
  }

  return (
    // Not dismissable: nothing can be read without a key.
    <Modal.Backdrop isOpen={!isAuthenticated} isDismissable={false} isKeyboardDismissDisabled>
      <Modal.Container placement="center">
        <Modal.Dialog className="sm:max-w-md w-full">
          <Modal.Header>
            <Modal.Icon className="bg-primary/10 text-primary"><KeyRound className="size-5" /></Modal.Icon>
            <Modal.Heading>{t('auth.title')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <p className="text-sm mb-4">{t('auth.subtitle')}</p>
            {DEMO_KEY && (
              <div className="mb-4 space-y-2 border border-border rounded bg-paper-100 p-3 text-xs">
                <p>{t('auth.demo_note')}</p>
                {/* Shown in full, so that visitors can also try the normal sign-in. */}
                <code className="block break-all select-all">{DEMO_KEY}</code>
                <Button size="sm" variant="outline" onPress={() => login('demo', DEMO_KEY)}>{t('auth.demo_open')}</Button>
              </div>
            )}
            <form id="auth-form" onSubmit={handleSubmit} className="space-y-4">
              <label className="block space-y-1">
                <span className="section-title">{t('auth.username_label')}</span>
                {/* The name is only displayed; it lets password managers save the key. */}
                <input name="username" autoComplete="username" placeholder={t('auth.username_placeholder')} className={INPUT_CLASS} />
              </label>
              <label className="block space-y-1">
                <span className="section-title">{t('auth.key_label')}</span>
                {/* Password type: hidden on screen and offered to password managers. */}
                <input name="key" type="password" autoComplete="current-password" placeholder={t('auth.key_placeholder')} className={INPUT_CLASS} />
              </label>
              <p className="text-xs text-ink-600">{t('auth.memory_note')}</p>
              {error && <p role="alert" className="text-xs text-tech-red">{error}</p>}
            </form>
          </Modal.Body>
          <Modal.Footer>
            {/* `form` links the button to the form, which is in another part of the window. */}
            <Button type="submit" form="auth-form" className="w-full">{t('auth.login')}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
