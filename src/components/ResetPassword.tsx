import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Language, Translation } from '@/i18n';
import { AuthShell } from '@/components/AuthShell';
import { getPasswordRequirementLabels, getPasswordStrength, passwordsMatch, validatePasswordPolicy } from '@/lib/password-policy';
import type { AuthSnapshot } from '@/lib/auth-recovery';

function ResetPassword({
  t,
  language,
  onLanguageChange,
  auth,
  onUpdate,
  onBack,
}: {
  t: Translation;
  language: Language;
  onLanguageChange: (language: Language) => void;
  auth: AuthSnapshot;
  onUpdate: (password: string) => Promise<boolean>;
  onBack: () => Promise<boolean>;
}) {
  const a = t.auth;
  const r = a.reset;
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const loading = auth.working;
  const canUpdate = auth.status === 'recovery';
  const [error, setError] = useState('');
  const policy = validatePasswordPolicy(password);
  const strength = getPasswordStrength(password);
  const requirements = getPasswordRequirementLabels(language);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || !canUpdate) return;
    if (!policy.valid) {
      setError(r.passwordRequired);
      return;
    }
    if (!passwordsMatch(password, confirmation)) {
      setError(r.passwordMismatch);
      return;
    }
    setError('');
    await onUpdate(password);
    setPassword('');
    setConfirmation('');
  }

  const back = () => { if (!loading) void onBack(); };
  const message = auth.error ? r[auth.error] : error;

  return (
    <AuthShell t={t} language={language} onLanguageChange={onLanguageChange} onBack={back} backDisabled={loading}>
      <div className="au-view">
        {!canUpdate && auth.status !== 'updating' ? (
          <div className="au-sent" role="status" aria-live="polite">
            <h1>{auth.passwordUpdated ? r.updatedTitle : r.recoveryBlockedTitle}</h1>
            <p className="au-sub">{auth.passwordUpdated ? r.updatedText : r.recoveryBlockedText}</p>
            {message && <p role="alert" className="ws-error">{message}</p>}
            <button type="button" className="ws-btn primary glow au-submit" onClick={back} disabled={loading}>
              {loading ? r.signingOut : r.retrySignOut}
            </button>
          </div>
        ) : (
          <>
            <h1>{r.newPasswordTitle}</h1>
            <p className="au-sub">{r.newPasswordSubtitle}</p>
            {message && <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded px-3 py-2 mb-4" role="alert">{message}</div>}
            <form className="au-form" noValidate onSubmit={(event) => void submit(event)}>
              <div className="ws-field">
                <label htmlFor="au-new-password">{a.signUp.password}</label>
                <input id="au-new-password" type="password" disabled={loading} autoComplete="new-password" className="ws-input" value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} aria-describedby="au-password-requirements" />
                <small className="ws-error">{r.passwordHint}</small>
                <ul id="au-password-requirements" className="text-xs text-neutral-400 mt-2 space-y-1">
                  {requirements.map((label, index) => {
                    const passed = [policy.minLength, policy.hasLowercase, policy.hasUppercase, policy.hasNumber, policy.hasSymbol][index];
                    return <li key={label} className={passed ? 'text-emerald-400' : ''}>{passed ? '✓' : '•'} {label}</li>;
                  })}
                </ul>
                {password.length > 0 && <p className="text-xs text-neutral-400 mt-2">{strength === 3 ? a.signUp.strengthStrong : strength === 2 ? a.signUp.strengthFair : a.signUp.strengthWeak}</p>}
              </div>
              <div className="ws-field">
                <label htmlFor="au-confirm-password">{r.confirmPassword}</label>
                <input id="au-confirm-password" type="password" disabled={loading} autoComplete="new-password" className="ws-input" value={confirmation} placeholder={r.confirmPasswordPlaceholder} onChange={(event) => { setConfirmation(event.target.value); setError(''); }} />
              </div>
              <button type="submit" className="ws-btn primary glow au-submit" disabled={loading || !canUpdate || !policy.valid || !passwordsMatch(password, confirmation)}>
                {loading && <i className="au-spin" aria-hidden="true" />}
                {loading ? r.updating : r.update}
              </button>
            </form>
            <p className="au-switch">
              <button type="button" className="au-link strong" onClick={back} disabled={loading}>{r.back}</button>
            </p>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export default ResetPassword;
