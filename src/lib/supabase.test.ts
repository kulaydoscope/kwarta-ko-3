import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSupabaseProjectRef,
  isSupabaseConfigured,
  getSupabaseClient,
  checkSupabaseHealth,
} from './supabase.ts';

test('Supabase client: configuration and project ref extraction', () => {
  // Verifies environment variables are recognized
  assert.equal(typeof isSupabaseConfigured, 'boolean');

  const ref = getSupabaseProjectRef();
  assert.equal(typeof ref, 'string');
  if (isSupabaseConfigured) {
    assert.ok(ref.length > 0, 'Project ref should be non-empty when configured');
  }
});

test('Supabase client: singleton instance caching', () => {
  if (isSupabaseConfigured) {
    const client1 = getSupabaseClient();
    const client2 = getSupabaseClient();
    assert.ok(client1 !== null, 'Client should be instantiated');
    assert.strictEqual(client1, client2, 'Client instance should be cached singleton');
  } else {
    assert.strictEqual(getSupabaseClient(), null);
  }
});

test('Supabase health check: returns structured response without unhandled exceptions', async () => {
  const health = await checkSupabaseHealth();
  assert.equal(typeof health.connected, 'boolean');
  assert.equal(typeof health.latencyMs, 'number');
  assert.equal(typeof health.projectRef, 'string');
  assert.ok(health.latencyMs >= 0);
});

test('Supabase profile functions: method signatures and error handling', async () => {
  // Test getSupabaseProfile without valid authenticated session returns null safely
  const profile = await import('./supabase.ts').then((m) => m.getSupabaseProfile('non-existent-user-id'));
  assert.strictEqual(profile, null);
});

