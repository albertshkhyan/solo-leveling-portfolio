import { afterEach, describe, expect, it } from 'vitest';
import { sparesData } from './sparesData';

describe('sparesData', () => {
  const setConnection = (connection: object | undefined) =>
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });
  afterEach(() => setConnection(undefined));

  it('is false where the browser does not tell', () => {
    expect(sparesData()).toBe(false);
  });

  it('is true with Save-Data on, or below 4G', () => {
    setConnection({ saveData: false, effectiveType: '4g' });
    expect(sparesData()).toBe(false);
    setConnection({ saveData: true, effectiveType: '4g' });
    expect(sparesData()).toBe(true);
    setConnection({ saveData: false, effectiveType: '3g' });
    expect(sparesData()).toBe(true);
  });
});
