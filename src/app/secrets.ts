// Secrets (the GitHub token) live in Android's encrypted storage: values are
// encrypted with AES-GCM using a key held in the Android Keystore. They are
// never written to the repo, Google Drive, exports or app code.
// In a desktop browser (development only) the plugin falls back to
// localStorage, so don't use a real token there.
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const PREFIX_SET = SecureStorage.setKeyPrefix('kpl_').catch(() => {});

export async function getSecret(key: string): Promise<string | null> {
  await PREFIX_SET;
  try { return await SecureStorage.getItem(key); } catch { return null; }
}
export async function setSecret(key: string, value: string): Promise<void> {
  await PREFIX_SET;
  await SecureStorage.setItem(key, value);
}
export async function removeSecret(key: string): Promise<void> {
  await PREFIX_SET;
  try { await SecureStorage.removeItem(key); } catch { /* already gone */ }
}
