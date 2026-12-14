import { openToken, sealToken } from './token-crypto';

const SECRET = 'x'.repeat(48);

describe('token-crypto', () => {
  it('cifra y descifra', () => {
    const sealed = sealToken(SECRET, '1//refresh-token');
    expect(sealed).not.toContain('refresh-token');
    expect(openToken(SECRET, sealed)).toBe('1//refresh-token');
  });

  it('cada cifrado es distinto (IV aleatorio)', () => {
    expect(sealToken(SECRET, 'a')).not.toBe(sealToken(SECRET, 'a'));
  });

  it('rechaza otra clave, textos alterados o mal formados', () => {
    const sealed = sealToken(SECRET, 'secreto');
    expect(openToken('y'.repeat(48), sealed)).toBeNull();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('otro').toString('base64url');
    expect(openToken(SECRET, parts.join('.'))).toBeNull();
    expect(openToken(SECRET, 'basura')).toBeNull();
  });
});
