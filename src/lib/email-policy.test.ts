import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidEmailAddress } from './email-policy.ts';

test('accepts common personal email providers', () => {
  for (const email of [
    'person@gmail.com',
    'person@outlook.com',
    'person@hotmail.com',
    'person@yahoo.com',
    'person@icloud.com',
    'person@proton.me',
  ]) {
    assert.equal(isValidEmailAddress(email), true, email);
  }
});

test('accepts corporate and custom-domain email addresses', () => {
  assert.equal(isValidEmailAddress('person@company.com'), true);
  assert.equal(isValidEmailAddress('person@sub.company.co.uk'), true);
});

test('trims surrounding whitespace before validating', () => {
  assert.equal(isValidEmailAddress('  person@gmail.com  '), true);
});

test('rejects malformed email addresses regardless of provider', () => {
  for (const email of ['', 'person', 'person@', '@gmail.com', 'person@gmail', 'person gmail.com', 'person@@gmail.com']) {
    assert.equal(isValidEmailAddress(email), false, email);
  }
});
