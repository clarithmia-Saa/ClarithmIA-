export type PasswordPolicy = {
  valid: boolean;
  minLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  unmet: string[];
};

export type PasswordStrength = 0 | 1 | 2 | 3;

export function validatePasswordPolicy(value: string): PasswordPolicy {
  const candidate = value ?? '';

  // Count perceived characters without altering the password sent to Auth.
  const length = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(candidate)).length;
  const checks = {
    minLength: length >= 12,
    hasLowercase: /[a-z]/.test(candidate),
    hasUppercase: /[A-Z]/.test(candidate),
    hasNumber: /\d/.test(candidate),
    hasSymbol: /[\p{P}\p{S}]/u.test(candidate),
  };

  const unmet = [
    !checks.minLength ? '12+ characters' : null,
    !checks.hasLowercase ? '1 lowercase letter' : null,
    !checks.hasUppercase ? '1 uppercase letter' : null,
    !checks.hasNumber ? '1 number' : null,
    !checks.hasSymbol ? '1 symbol' : null,
  ].filter((item): item is string => Boolean(item));

  return {
    valid: Object.values(checks).every(Boolean),
    minLength: checks.minLength,
    hasLowercase: checks.hasLowercase,
    hasUppercase: checks.hasUppercase,
    hasNumber: checks.hasNumber,
    hasSymbol: checks.hasSymbol,
    unmet,
  };
}

export function getPasswordStrength(value: string): PasswordStrength {
  const password = value ?? '';

  if (!password) {
    return 0;
  }

  const policy = validatePasswordPolicy(password);

  if (policy.valid) {
    return 3;
  }

  if (!policy.minLength) {
    return 1;
  }

  const matched = [
    policy.minLength,
    policy.hasLowercase,
    policy.hasUppercase,
    policy.hasNumber,
    policy.hasSymbol,
  ].filter(Boolean).length;

  if (matched >= 3) {
    return 2;
  }

  return 1;
}

export function passwordsMatch(password: string, confirmPassword: string): boolean {
  return password.length > 0 && confirmPassword.length > 0 && password === confirmPassword;
}

export function getPasswordRequirementLabels(language: 'en' | 'pt'): string[] {
  if (language === 'pt') {
    return ['12+ caracteres', '1 letra minúscula', '1 letra maiúscula', '1 número', '1 símbolo'];
  }

  return ['12+ characters', '1 lowercase letter', '1 uppercase letter', '1 number', '1 symbol'];
}
