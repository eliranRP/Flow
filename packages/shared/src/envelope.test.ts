import { describe, expect, it } from "vitest";
import { decodeKek, openApiKey, sealApiKey } from "../../../supabase/functions/_shared/envelope.ts";

describe("connector key envelope", () => {
  it("round-trips the API key and does not leave it in the ciphertext hex", async () => {
    const kek = decodeKek(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"));
    const secret = "unit-test-key-not-a-real-secret";
    const sealed = await sealApiKey(secret, kek, "1");
    expect(sealed.keyCiphertext.includes(secret)).toBe(false);
    expect(sealed.dekCiphertext.startsWith("\\x")).toBe(true);
    await expect(openApiKey(sealed, kek)).resolves.toBe(secret);
  });

  it("binds version 2 to the company and still opens a version 1 seal", async () => {
    const kek = decodeKek(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"));
    const secret = "unit-test-key-not-a-real-secret";
    const company = "11111111-1111-1111-1111-111111111111";
    const sealed = await sealApiKey(secret, kek, "2", company);
    await expect(openApiKey(sealed, kek, company)).resolves.toBe(secret);
    await expect(openApiKey(sealed, kek, "22222222-2222-2222-2222-222222222222")).rejects.toThrow();
    await expect(openApiKey(sealed, kek)).rejects.toThrow();
    const legacy = await sealApiKey(secret, kek, "1");
    await expect(openApiKey(legacy, kek)).resolves.toBe(secret);
    await expect(openApiKey(legacy, kek, company)).resolves.toBe(secret);
  });

  it("stores the KEK id and the envelope format separately", async () => {
    const kek = decodeKek(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"));
    const secret = "unit-test-key-not-a-real-secret";
    const company = "11111111-1111-1111-1111-111111111111";
    const sealed = await sealApiKey(secret, kek, "1", company, "2");
    expect(sealed.kekVersion).toBe("1");
    expect(sealed.envelopeVersion).toBe("2");
    await expect(openApiKey(sealed, kek, company)).resolves.toBe(secret);
    const oldFormat = await sealApiKey(secret, kek, "2", company);
    const { envelopeVersion: _dropped, ...withoutFormat } = oldFormat;
    await expect(openApiKey(withoutFormat, kek, company)).resolves.toBe(secret);
  });

  it("binds version 3 to the company and the provider", async () => {
    const kek = decodeKek(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"));
    const secret = "unit-test-key-not-a-real-secret";
    const company = "11111111-1111-1111-1111-111111111111";
    const other = "22222222-2222-2222-2222-222222222222";
    const sealed = await sealApiKey(secret, kek, "1", company, "3", "mercury");
    expect(sealed.kekVersion).toBe("1");
    expect(sealed.envelopeVersion).toBe("3");
    expect(sealed.keyCiphertext.includes(secret)).toBe(false);
    await expect(openApiKey(sealed, kek, company, "mercury")).resolves.toBe(secret);
    await expect(openApiKey(sealed, kek, other, "mercury")).rejects.toThrow();
    await expect(openApiKey(sealed, kek, company, "other")).rejects.toThrow();
    await expect(openApiKey(sealed, kek, company)).rejects.toThrow();
    await expect(openApiKey(sealed, kek)).rejects.toThrow();
    await expect(sealApiKey(secret, kek, "1", company, "3")).rejects.toThrow();
    await expect(sealApiKey(secret, kek, "1", undefined, "4", "mercury")).rejects.toThrow();
    const format2 = await sealApiKey(secret, kek, "2", company);
    await expect(openApiKey(format2, kek, company, "mercury")).resolves.toBe(secret);
    const format1 = await sealApiKey(secret, kek, "1");
    await expect(openApiKey(format1, kek)).resolves.toBe(secret);
  });
});
