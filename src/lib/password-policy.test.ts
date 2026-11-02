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

test('exactly twelve perceived characters satisfy the length boundary', () => {
  assert.equal(validatePasswordPolicy('Abcdefghij1!').valid, true);
  assert.equal(validatePasswordPolicy('Abcdefghi1!').minLength, false);
});

test('decomposed accents and isolated combining marks are not symbols', () => {
  assert.equal(validatePasswordPolicy('ArvoreSegura123\u0301').hasSymbol, false);
  assert.equal(validatePasswordPolicy('A\u0301rvoreSegura123').hasSymbol, false);
});

test('decomposed letters count as one character without normalizing submitted passwords', () => {
  assert.equal(validatePasswordPolicy('Abcdefgh1!a\u0301').minLength, false);
  assert.equal(validatePasswordPolicy('Abcdefgh1!á').minLength, false);
  assert.equal(passwordsMatch('Abcdefgh1!a\u0301', 'Abcdefgh1!á'), false);
});

test('complex emoji sequences are one perceived character and a real symbol', () => {
  assert.equal(validatePasswordPolicy('Abcdefgh1👨‍👩‍👧‍👦').minLength, false);
  assert.equal(validatePasswordPolicy('Abcdefghij1👨‍👩‍👧‍👦').valid, true);
  assert.equal(validatePasswordPolicy('Abcdefghij1😀').hasSymbol, true);
});

test('unicode whitespace and invisible controls cannot satisfy the symbol criterion', () => {
  for (const suffix of [' ', '\t', '\n', '\u00a0', '\u200b', '\u200d', '\u0000']) {
    assert.equal(validatePasswordPolicy(`Abcdefghijkl1${suffix}`).hasSymbol, false);
  }
});

test('accented uppercase alone cannot substitute for the documented ASCII uppercase', () => {
  assert.equal(validatePasswordPolicy('Ábcdefghijkl1!').hasUppercase, false);
});

test('accented lowercase alone cannot substitute for the documented ASCII lowercase', () => {
  assert.equal(validatePasswordPolicy('ABCDEFGHIJKá1!').hasLowercase, false);
});

test('unicode digits alone cannot substitute for the documented ASCII digit', () => {
  assert.equal(validatePasswordPolicy('Abcdefghijkl١!').hasNumber, false);
});
