import { describe, expect, it } from 'vitest';
import { contactLabel, parseContact } from '@/core/contact';

describe('sign-in contact', () => {
  it.each(['01012345678', '010 1234 5678', '+20 101 234 5678', '00201012345678', '201012345678', '٠١٠١٢٣٤٥٦٧٨'])('reads %s as one Egyptian mobile', (n) => { expect(parseContact(n)).toEqual({ phone: '+201012345678' }); });
  it('reads addresses and foreign numbers', () => { expect(parseContact(' A@Demo.Invalid ')).toEqual({ email: 'a@demo.invalid' }); expect(parseContact('+966512345678')).toEqual({ phone: '+966512345678' }); });
  it.each(['', '123', '0223456789', '01312345678', '0101234567', '+2010123', 'name', 'a@b', '010123456789'])('refuses %s', (n) => { expect(parseContact(n)).toBeNull(); });
  it('shows the number the way it is dialled locally', () => { expect(contactLabel('', '201012345678')).toBe('01012345678'); expect(contactLabel(null, '966512345678')).toBe('+966512345678'); expect(contactLabel('a@b.c', '1')).toBe('a@b.c'); expect(contactLabel()).toBe(''); });
});
