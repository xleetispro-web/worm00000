import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  decryptSecret,
  encryptSecret,
  maskSecretValue,
  validateSafeApiBaseUrl,
} from '../server/apiKeyVault.ts';

test('encryptSecret and decryptSecret round-trip cleanly with unique IVs', () => {
  const key = crypto.randomBytes(32);
  const raw = 'vk_live_secret_token_987654321';

  const enc1 = encryptSecret(raw, key);
  const enc2 = encryptSecret(raw, key);

  assert.ok(enc1.startsWith('enc:v1:'));
  assert.notEqual(enc1, enc2, 'random IV should produce distinct ciphertexts');
  assert.equal(decryptSecret(enc1, key), raw);
  assert.equal(decryptSecret(enc2, key), raw);
});

test('decryptSecret rejects tampered ciphertext or wrong key', () => {
  const key1 = crypto.randomBytes(32);
  const key2 = crypto.randomBytes(32);
  const enc = encryptSecret('sk-test-1234567890', key1);

  assert.equal(decryptSecret(enc, key2), null);

  const parts = enc.split(':');
  parts[parts.length - 1] = Buffer.from('tampered-payload').toString('base64');
  assert.equal(decryptSecret(parts.join(':'), key1), null);
  assert.equal(decryptSecret('plain-unencrypted-value', key1), null);
});

test('maskSecretValue conceals middle characters for short and long secrets', () => {
  assert.equal(maskSecretValue(''), '');
  assert.equal(maskSecretValue(null), '');
  assert.equal(maskSecretValue('abcdef'), 'ab••••ef');
  assert.equal(maskSecretValue('vk_test_verify_12345678'), 'vk_t••••••••5678');
});

test('validateSafeApiBaseUrl accepts public HTTPS URLs and normalizes trailing slashes', () => {
  const venice = validateSafeApiBaseUrl('https://api.venice.ai/api/v1///');
  assert.equal(venice.valid, true);
  assert.equal(venice.normalized, 'https://api.venice.ai/api/v1');

  const openai = validateSafeApiBaseUrl('https://openrouter.ai/api/v1');
  assert.equal(openai.valid, true);
  assert.equal(openai.normalized, 'https://openrouter.ai/api/v1');
});

test('validateSafeApiBaseUrl blocks insecure HTTP, SSRF private/loopback hosts, and credentials', () => {
  const blockedUrls = [
    'http://api.venice.ai/api/v1',
    'https://localhost:3000/v1',
    'https://127.0.0.1/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.1/api',
    'https://172.16.5.10/api',
    'https://192.168.1.1/api',
    'https://[::1]/v1',
    'https://user:pass@api.venice.ai/api/v1',
    'ftp://api.venice.ai/api/v1',
    'not-a-url',
  ];

  for (const url of blockedUrls) {
    const result = validateSafeApiBaseUrl(url);
    assert.equal(result.valid, false, `expected ${url} to be rejected`);
  }
});
