/** How a member is reached and signs in: an e-mail address or a mobile number in international form. */
export type Contact = { email: string } | { phone: string };

const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));

/** Accepts the number as people write it (010…, +20 10…, 0020…, Arabic digits). Null when it is neither a number nor an address. */
export function parseContact(raw: string): Contact | null {
  const text = latin(raw).trim();
  if (text.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? { email: text.toLowerCase() } : null;
  const digits = text.replace(/[\s().-]/g, '').replace(/^00/, '+');
  const egypt = /^(?:\+?20|0)(1[0125]\d{8})$/.exec(digits);
  if (egypt) return { phone: `+20${egypt[1]}` };
  return /^\+(?!20)[1-9]\d{7,14}$/.test(digits) ? { phone: digits } : null;
}

/** What people see. The server keeps numbers without the plus sign. */
export function contactLabel(email?: string | null, phone?: string | null): string {
  if (email) return email;
  const digits = (phone ?? '').replace(/^\+/, '');
  return /^201\d{9}$/.test(digits) ? `0${digits.slice(2)}` : digits && `+${digits}`;
}
