// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button } from '@heroui/react'
import { KeyRound, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../context/AuthContext'
import { useSignIn } from '../../hooks/useSignIn'

/** Prefix of AGE identities. Checking it catches a public key pasted by mistake. */
const KEY_PREFIX = 'AGE-SECRET-KEY-PQ-1'

/** Prefix of the keys made before `rencrypt` 0.7, which no site accepts any more. */
const OLD_KEY_PREFIX = 'AGE-SECRET-KEY-1'

/**
 * Keys of a public demonstration, all `undefined` on a real site.
 *
 * They are written in the published code, therefore readable by everyone. They must only
 * be set by `npm run build:demo`, whose documents are invented. Two keys show that two
 * readers do not see the same documents.
 */
const DEMO_KEYS = [
  { name: 'staff', key: import.meta.env.VITE_DEMO_STAFF_KEY as string | undefined },
  { name: 'customer', key: import.meta.env.VITE_DEMO_CUSTOMER_KEY as string | undefined },
].filter((demo): demo is { name: string; key: string } => Boolean(demo.key))

const INPUT_CLASS =
  'w-full px-3 py-2 rounded border border-border bg-surface font-mono text-sm focus:outline-none focus:ring-1 focus:ring-primary'

/**
 * Asks for the private key.
 *
 * There is no account and no server to check the key: a wrong one is noticed
 * when it opens none of the lists of documents. This window then comes back.
 *
 * It does not use the `Modal` of the component library, on purpose. That one disables
 * everything outside the window, including what is added to the page later. The menu of a
 * password manager, such as 1Password, is added there, and could then not be
 * used. Here, `Layout` disables only the page of the site, so the menu keeps working.
 */
export default function AuthModal() {
  const { t } = useTranslation()
  const { login, logout, setAsking } = useAuth()
  const { isOpen, canClose, wrongKey } = useSignIn()
  const [error, setError] = useState<string | null>(null)
  const firstField = useRef<HTMLInputElement>(null)

  /** Closes the window. A key that opens nothing is forgotten, or it would come back. */
  const close = useCallback(() => {
    if (!canClose) return
    setError(null)
    setAsking(false)
    if (wrongKey) logout()
  }, [canClose, logout, setAsking, wrongKey])

  useEffect(() => {
    if (!isOpen) return
    // The keyboard must start inside the window. Password managers also offer their help
    // when a field gets the focus.
    firstField.current?.focus()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    // On the document: the focus may be on the background after a click.
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [close, isOpen])

  /** Checks the shape of the key, then opens the session. */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // The fields are read here instead of being kept in React state, so that the key
    // is not copied into the component at every keystroke. It also accepts the managers
    // that fill a field without telling the page.
    const { username, password } = event.currentTarget.elements as unknown as Record<'username' | 'password', HTMLInputElement>
    const key = password.value.trim()
    if (!key) return setError(t('auth.error_required'))
    // Not a typing error: these readers must know that they have to ask for another key.
    if (key.startsWith(OLD_KEY_PREFIX)) return setError(t('auth.error_old_key'))
    if (!key.startsWith(KEY_PREFIX)) return setError(t('auth.error_format'))
    setError(null)
    login(username.value, key)
  }

  if (!isOpen) return null
  return (
    // Above the navigation bar. A click counts only on the background itself, not inside the
    // window, nor in the menu of a password manager, which is elsewhere in the page.
    <div className="fixed inset-0 z-100 flex overflow-auto overscroll-contain bg-black/50 p-4" onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="auth-title" className="relative m-auto w-full sm:max-w-md rounded-lg border border-border bg-surface p-6 shadow-xl">
        {canClose && (
          <button type="button" aria-label={t('auth.close')} onClick={close} className="absolute top-3 right-3 p-1 text-ink-600 hover:text-ink-800"><X className="size-4" /></button>
        )}
        <div className="flex items-center gap-3 mb-3">
          <span className="rounded-full p-2 bg-primary/10 text-primary"><KeyRound className="size-5" /></span>
          <h2 id="auth-title" className="font-bold">{t('auth.title')}</h2>
        </div>
        <p className="text-sm mb-4">{t('auth.subtitle')}</p>
        {DEMO_KEYS.length > 0 && (
          <div className="mb-4 space-y-2 border border-border rounded bg-paper-100 p-3 text-xs">
            <p>{t('auth.demo_note')}</p>
            {DEMO_KEYS.map(({ name, key }) => (
              <div key={name} className="space-y-1">
                <Button size="sm" variant="outline" onPress={() => login(name, key)}>{t(`auth.demo_${name}`)}</Button>
                {/* Shown in full, so that visitors can also try the normal sign-in. */}
                <code className="block break-all select-all">{key}</code>
              </div>
            ))}
          </div>
        )}
        {/* The advice of 1Password for forms: unique identifiers with the usual names, a label
            linked to each field, the button inside the form, and `post`. Nothing is ever posted:
            the key would otherwise be in the address if the script above failed. */}
        <form id="sign-in" name="sign-in" method="post" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="username" className="section-title">{t('auth.username_label')}</label>
            {/* The name is only displayed; it lets password managers save the key. */}
            <input ref={firstField} id="username" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
              placeholder={t('auth.username_placeholder')} className={INPUT_CLASS} />
          </div>
          <div className="space-y-1">
            <label htmlFor="password" className="section-title">{t('auth.key_label')}</label>
            {/* Password type and name: hidden on screen and recognized by password managers. */}
            <input id="password" name="password" type="password" autoComplete="current-password"
              placeholder={t('auth.key_placeholder')} className={INPUT_CLASS} />
          </div>
          <p className="text-xs text-ink-600">{t('auth.memory_note')}</p>
          {(error || wrongKey) && <p role="alert" className="text-xs text-tech-red">{error ?? t('auth.error_wrong_key')}</p>}
          <Button type="submit" className="w-full">{t('auth.login')}</Button>
        </form>
      </div>
    </div>
  )
}
