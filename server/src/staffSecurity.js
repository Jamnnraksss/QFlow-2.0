import { createHash, randomBytes } from 'node:crypto';

// 128-bit one-time recovery code, displayed as 8 four-character groups.
export function generateRecoveryCode() {
  return randomBytes(16).toString('hex').match(/.{1,4}/g).join('-');
}
export function normalizeRecoveryCode(value) {
  return typeof value==='string' ? value.replace(/[\s-]/g,'').toLowerCase() : '';
}
export function validRecoveryCode(value) {
  return /^[a-f0-9]{32}$/.test(normalizeRecoveryCode(value));
}
export function hashRecoveryCode(value) {
  return createHash('sha256').update(normalizeRecoveryCode(value)).digest('hex');
}
export function validNewPassword(value) {
  return typeof value==='string' && Buffer.byteLength(value,'utf8')>=10 &&
    Buffer.byteLength(value,'utf8')<=72;
}
