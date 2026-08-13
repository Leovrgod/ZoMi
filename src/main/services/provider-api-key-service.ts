import { safeStorage } from "electron";
import type { AppDatabase } from "../persistence/database";

export interface ProviderApiKey {
  provider: string;
  apiKey: string;
}

export interface SecretCodec {
  isAvailable(): boolean;
  encrypt(value: string): string;
  decrypt(value: string): string;
}

const electronSecretCodec: SecretCodec = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (value) => safeStorage.encryptString(value).toString("base64"),
  decrypt: (value) => safeStorage.decryptString(Buffer.from(value, "base64")),
};

/**
 * Stores provider API keys as OS-encrypted values in local app metadata.
 * The plaintext value is returned only to the main-process Pi adapter when it
 * needs to restore Pi's documented runtime API-key overlay.
 */
export class ProviderApiKeyService {
  constructor(private readonly db: AppDatabase, private readonly codec: SecretCodec = electronSecretCodec) {}

  list(): ProviderApiKey[] {
    const stored = this.readStored();
    return Object.entries(stored).map(([provider, encrypted]) => ({ provider, apiKey: this.decrypt(encrypted) }));
  }

  save(provider: string, apiKey: string): void {
    const value = apiKey.trim();
    if (!value) throw new Error("API key is required");
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable for provider credentials");
    const stored = this.readStored();
    stored[provider] = this.codec.encrypt(value);
    this.db.setJsonSetting("provider_api_keys", stored);
  }

  remove(provider: string): void {
    const stored = this.readStored();
    if (!(provider in stored)) return;
    delete stored[provider];
    this.db.setJsonSetting("provider_api_keys", stored);
  }

  private decrypt(value: string): string {
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable for provider credentials");
    try {
      return this.codec.decrypt(value);
    } catch {
      throw new Error("A stored provider credential could not be decrypted");
    }
  }

  private readStored(): Record<string, string> {
    const value = this.db.getJsonSetting("provider_api_keys");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string"));
  }
}
