import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getPasswordStrength,
  passwordsMatch,
  validatePasswordPolicy,
} from './password-policy.ts';

test('rejects passwords shorter than 12 characters', () => {
  const result = validatePasswordPolicy('Abc123!xyz');

  assert.equal(result.minLength, false);
  assert.equal(result.valid, false);
  assert.ok(result.unmet.includes('12+ characters'));
});

test('requires an ASCII lowercase letter', () => {
  assert.equal(validatePasswordPolicy('ABCDEFGHIJ1!á').hasLowercase, false);
});

test('requires an ASCII uppercase letter', () => {
  assert.equal(validatePasswordPolicy('abcdefghij1!á').hasUppercase, false);
});

test('requires a number', () => {
  assert.equal(validatePasswordPolicy('Abcdefghijkl!').hasNumber, false);
});

test('requires a symbol', () => {
  assert.equal(validatePasswordPolicy('Abcdefghijkl1').hasSymbol, false);
});

test('whitespace is not a symbol', () => {
  assert.equal(validatePasswordPolicy('Abcdefghij1 ').hasSymbol, false);
});

test('accented letters are not treated as symbols', () => {
  assert.equal(validatePasswordPolicy('ÁrvoreSegura123').hasSymbol, false);
});

test('accepts a password with accented letters and a real symbol', () => {
  const result = validatePasswordPolicy('ÁrvoreSegura123!');

  assert.equal(result.valid, true);
  assert.equal(result.hasLowercase, true);
  assert.equal(result.hasUppercase, true);
  assert.equal(result.hasNumber, true);
  assert.equal(result.hasSymbol, true);
});

test('passwords match only when both values are non-empty and equal', () => {
  assert.equal(passwordsMatch('Abcdefghij1!', 'Abcdefghij1!'), true);
  assert.equal(passwordsMatch('Abcdefghij1!', 'Abcdefghij1?'), false);
  assert.equal(passwordsMatch('', ''), false);
  assert.equal(passwordsMatch('Abcdefghij1!', ''), false);
});

test('password strength is empty for an empty value', () => {
  assert.equal(getPasswordStrength(''), 0);
});

test('password strength is weak when policy is incomplete and shorter than 12 characters', () => {
  assert.equal(getPasswordStrength('Abc123!'), 1);
});

test('password strength is fair when at least three policy criteria are met', () => {
  assert.equal(getPasswordStrength('Abcdefghijkl1'), 2);
});

test('password strength is strong when the full policy is met', () => {
  assert.equal(getPasswordStrength('Abcdefghijkl1!'), 3);
});
