import { EMAIL_REQUIRED, PASSWORD_REQUIRED, validateCredentials } from './credentials-form';

describe('validateCredentials', () => {
  it('accepts both fields and trims the email only', () => {
    expect(validateCredentials('  a@example.test  ', ' pass word ')).toEqual({
      ok: true,
      credentials: { email: 'a@example.test', password: ' pass word ' },
    });
  });

  it('names the email when it is empty after trimming', () => {
    expect(validateCredentials('   ', 'x')).toEqual({ ok: false, errors: { email: EMAIL_REQUIRED } });
    expect(EMAIL_REQUIRED).toBe('Enter your email');
  });

  it('names the password when it is empty', () => {
    expect(validateCredentials('a@example.test', '')).toEqual({ ok: false, errors: { password: PASSWORD_REQUIRED } });
    expect(PASSWORD_REQUIRED).toBe('Enter your password');
  });

  it('names both when both are empty', () => {
    expect(validateCredentials('', '')).toEqual({ ok: false, errors: { email: EMAIL_REQUIRED, password: PASSWORD_REQUIRED } });
  });

  it('does not check the email shape', () => {
    expect(validateCredentials('not-an-email', 'x').ok).toBe(true);
  });
});
