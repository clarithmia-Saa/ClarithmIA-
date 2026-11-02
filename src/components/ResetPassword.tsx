import { useState } from 'react';
import type { Language, Translation } from '@/i18n';
import { AuthShell } from '@/components/AuthShell';
import { getPasswordRequirementLabels, getPasswordStrength, passwordsMatch, validatePasswordPolicy } from '@/lib/password-policy';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';

function ResetPassword({
  t,
  language,
  onLanguageChange,
  onComplete,
  onBack,
}: {
  t: Translation;
  language: Language;
  onLanguageChange: (language: Language) => void;
  onComplete: () => void;
  onBack: () => void;
}) {
  const a = t.auth;
  const r = a.reset;
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(false);
  const policy = validatePasswordPolicy(password);
  const strength = getPasswordStrength(password);
  const requirements = getPasswordRequirementLabels(language);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || updated) return;
    if (!isSupabaseConfigured() || !policy.valid) {
      setError(r.passwordRequired);
      return;
    }
    if (!passwordsMatch(password, confirmation)) {
      setError(r.passwordMismatch);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        console.warn('[ClarithmIA Password Recovery Error]', updateError.message);
        setError(r.updateError);
        return;
      }
      setUpdated(true);
    } catch (err) {
      console.error('[ClarithmIA Password Recovery Error]', err);
      setError(r.updateError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell t={t} language={language} onLanguageChange={onLanguageChange} onBack={onBack}>
      <div className="au-view">
        {updated ? (
          <div className="au-sent" role="status" aria-live="polite">
            <h1>{r.updatedTitle}</h1>
            <p className="au-sub">{r.updatedText}</p>
            <button type="button" className="ws-btn primary glow au-submit" onClick={onComplete}>
              {r.continue}
            </button>
          </div>
        ) : (
          <>
            <h1>{r.newPasswordTitle}</h1>
            <p className="au-sub">{r.newPasswordSubtitle}</p>
            {error && <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded px-3 py-2 mb-4" role="alert">{error}</div>}
            <form className="au-form" noValidate onSubmit={(event) => void submit(event)}>
              <div className="ws-field">
                <label htmlFor="au-new-password">{a.signUp.password}</label>
                <input id="au-new-password" type="password" autoComplete="new-password" className="ws-input" value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} aria-describedby="au-password-requirements" />
                <small className="ws-error">{r.passwordHint}</small>
                <ul id="au-password-requirements" className="text-xs text-neutral-400 mt-2 space-y-1">
                  {requirements.map((label, index) => {
                    const passed = [policy.minLength, policy.hasLowercase, policy.hasUppercase, policy.hasNumber, policy.hasSymbol][index];
                    return <li key={label} className={passed ? 'text-emerald-400' : ''}>{passed ? '✓' : '•'} {label}</li>;
                  })}
                </ul>
                {password.length > 0 && <p className="text-xs text-neutral-400 mt-2">{a.signUp.strengthLabel}: {strength === 3 ? a.signUp.strengthStrong : strength === 2 ? a.signUp.strengthFair : a.signUp.strengthWeak}</p>}
              </div>
              <div className="ws-field">
                <label htmlFor="au-confirm-password">{r.confirmPassword}</label>
                <input id="au-confirm-password" type="password" autoComplete="new-password" className="ws-input" value={confirmation} placeholder={r.confirmPasswordPlaceholder} onChange={(event) => { setConfirmation(event.target.value); setError(''); }} />
              </div>
              <button type="submit" className="ws-btn primary glow au-submit" disabled={loading || !policy.valid || !passwordsMatch(password, confirmation)}>
                {loading && <i className="au-spin" aria-hidden="true" />}
                {loading ? r.updating : r.update}
              </button>
            </form>
            <p className="au-switch">
              <button type="button" className="au-link strong" onClick={onBack}>{r.back}</button>
            </p>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export default ResetPassword;
