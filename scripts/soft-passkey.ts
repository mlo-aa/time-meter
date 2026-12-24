// Passkey simulada por software (P-256). SOLO para scripts de Testnet:
// la llave vive en memoria y no hay usuario que confirme nada.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const b64u = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");
const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest();

export function softPasskey(rpId: string, origin: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = b64u(randomBytes(32));
  const authData = () =>
    Buffer.concat([sha256(rpId), Buffer.from([0x05]) /* UP | UV */, Buffer.alloc(4)]);
  const clientData = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

  return {
    async startRegistration({ optionsJSON }: { optionsJSON: { challenge: string } }) {
      return {
        id,
        rawId: id,
        type: "public-key" as const,
        clientExtensionResults: {},
        response: {
          publicKey: b64u(publicKey.export({ format: "der", type: "spki" })),
          clientDataJSON: b64u(clientData("webauthn.create", optionsJSON.challenge)),
          attestationObject: "",
          transports: [],
        },
      };
    },
    async startAuthentication({ optionsJSON }: { optionsJSON: { challenge: string } }) {
      const authenticatorData = authData();
      const clientDataJSON = clientData("webauthn.get", optionsJSON.challenge);
      const signature = sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), privateKey);
      return {
        id,
        rawId: id,
        type: "public-key" as const,
        clientExtensionResults: {},
        response: {
          authenticatorData: b64u(authenticatorData),
          clientDataJSON: b64u(clientDataJSON),
          signature: b64u(signature),
        },
      };
    },
  };
}
