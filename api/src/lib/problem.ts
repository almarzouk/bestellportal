/** RFC 9457 Problem Details */
export class Problem extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    public readonly detail?: string,
    public readonly code: string = 'error',
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(detail ?? title);
  }

  toJSON(instance?: string) {
    return {
      type: `urn:bestellportal:problem:${this.code}`,
      title: this.title,
      status: this.status,
      ...(this.detail ? { detail: this.detail } : {}),
      ...(instance ? { instance } : {}),
      code: this.code,
      ...this.extra,
    };
  }
}

export const badRequest = (detail: string, code = 'bad-request', extra?: Record<string, unknown>) =>
  new Problem(400, 'Ungültige Anfrage', detail, code, extra);
export const unauthorized = (detail = 'Bitte melden Sie sich an.') =>
  new Problem(401, 'Nicht angemeldet', detail, 'unauthorized');
export const forbidden = (detail = 'Für diese Aktion fehlt die Berechtigung.', code = 'forbidden') =>
  new Problem(403, 'Zugriff verweigert', detail, code);
export const notFound = (what = 'Ressource') =>
  new Problem(404, 'Nicht gefunden', `${what} wurde nicht gefunden.`, 'not-found');
export const conflict = (detail: string, code = 'conflict', extra?: Record<string, unknown>) =>
  new Problem(409, 'Konflikt', detail, code, extra);
export const unprocessable = (detail: string, code = 'unprocessable', extra?: Record<string, unknown>) =>
  new Problem(422, 'Nicht verarbeitbar', detail, code, extra);
export const demoReadOnly = () =>
  new Problem(
    403,
    'Demo-Konto',
    'Dies ist ein Demo-Konto mit Lesezugriff. Änderungen sind in der Demo-Umgebung nicht möglich.',
    'demo-read-only',
  );
