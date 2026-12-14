import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRecoveryCode, validRecoveryCode, hashRecoveryCode,
  validNewPassword, normalizeRecoveryCode } from '../src/staffSecurity.js';

test('recovery codes have 128 bits and verify in normalized form', () => {
  const code=generateRecoveryCode();
  assert.match(code,/^(?:[a-f0-9]{4}-){7}[a-f0-9]{4}$/);
  assert.equal(validRecoveryCode(code),true);
  assert.equal(validRecoveryCode(code.toUpperCase().replaceAll('-','')),true);
  assert.equal(hashRecoveryCode(code),hashRecoveryCode(normalizeRecoveryCode(code)));
});
test('recovery codes are not the same for separate calls', () => {
  assert.notEqual(generateRecoveryCode(),generateRecoveryCode());
});
test('invalid and short recovery codes are rejected', () => {
  for(const value of ['1234','',null,'abcd'.repeat(9),'g'.repeat(32)])
    assert.equal(validRecoveryCode(value),false);
});
test('password policy accepts 10-72 UTF-8 bytes', () => {
  assert.equal(validNewPassword('123456789'),false);
  assert.equal(validNewPassword('Password1234'),true);
  assert.equal(validNewPassword('x'.repeat(72)),true);
  assert.equal(validNewPassword('x'.repeat(73)),false);
});
