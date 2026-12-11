import { ApiError } from '@eum/api/errors';
import { describe, expect, it } from 'vitest';
import { isCancelEndpointUnavailable } from './cancel-unavailable';

describe('isCancelEndpointUnavailable', () => {
  it('treats HTTP 405 as the cancel endpoint not being available yet', () => {
    expect(isCancelEndpointUnavailable(new ApiError('HTTP', 'x', { status: 405 }))).toBe(true);
  });

  it('treats 404 as a general failure, not as unavailable', () => {
    expect(isCancelEndpointUnavailable(new ApiError('NOT_FOUND', 'x', { status: 404 }))).toBe(
      false,
    );
  });

  it('does not hide other failures behind the unavailable notice', () => {
    expect(isCancelEndpointUnavailable(new ApiError('HTTP', 'x', { status: 500 }))).toBe(false);
    expect(isCancelEndpointUnavailable(new Error('network'))).toBe(false);
  });
});
