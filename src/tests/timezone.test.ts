import { expect } from 'chai';
import '../shared/timezone.js';

describe('server timezone', () => {
  it('reads a time without a zone as Argentine time, wherever the server runs', () => {
    // The front sends "2026-12-19 19:00:00": in a server set to UTC that was 19:00Z, three hours off.
    expect(new Date('2026-12-19 19:00:00').toISOString()).to.equal('2026-12-19T22:00:00.000Z');
  });

  it('stores the time back as the same wall clock it was given', () => {
    expect(new Date('2026-12-19T22:00:00.000Z').getHours()).to.equal(19);
  });
});
