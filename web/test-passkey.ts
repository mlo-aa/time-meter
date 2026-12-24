// Passkey simulada con WebCrypto. SOLO para probar la página en localhost.
const b64u = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const text = (s: string) => new TextEncoder().encode(s);
const sha256 = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));

const keys = crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
const id = b64u(crypto.getRandomValues(new Uint8Array(32)));
const clientData = (type: string, challenge: string) =>
  text(JSON.stringify({ type, challenge, origin: location.origin, crossOrigin: false }));
const base = { id, rawId: id, type: "public-key", clientExtensionResults: {} };

/** La firma de WebCrypto viene como r||s; WebAuthn la entrega en DER. */
function der(raw: Uint8Array) {
  const int = (part: Uint8Array) => {
    let i = 0;
    while (i < part.length - 1 && part[i] === 0) i++;
    const v = [...part.slice(i)];
    if (v[0] & 0x80) v.unshift(0);
    return [2, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

const fake = {
  async startRegistration({ optionsJSON }: { optionsJSON: { challenge: string } }) {
    const spki = await crypto.subtle.exportKey("spki", (await keys).publicKey);
    return { ...base, response: {
      publicKey: b64u(spki), attestationObject: "", transports: [],
      clientDataJSON: b64u(clientData("webauthn.create", optionsJSON.challenge)),
    } };
  },
  async startAuthentication({ optionsJSON }: { optionsJSON: { challenge: string } }) {
    const authenticatorData = new Uint8Array([...await sha256(text(location.hostname)), 5, 0, 0, 0, 0]);
    const data = clientData("webauthn.get", optionsJSON.challenge);
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, (await keys).privateKey,
      new Uint8Array([...authenticatorData, ...await sha256(data)]),
    );
    return { ...base, response: {
      authenticatorData: b64u(authenticatorData), clientDataJSON: b64u(data),
      signature: b64u(der(new Uint8Array(signature))),
    } };
  },
};

// Segundo seguro, además del servidor: fuera de la propia máquina no hace nada,
// aunque este archivo llegara a publicarse por error.
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  (globalThis as { testWebAuthn?: unknown }).testWebAuthn = fake;
}
