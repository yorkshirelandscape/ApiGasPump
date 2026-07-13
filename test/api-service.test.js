import { jest } from '@jest/globals';

import { ApiService } from '../src/server/api_service.js';
import { installGasStubs } from './gas-stubs.js';

function fakeJob({
  id,
  destination,
  hasAccess = true,
  authUrl = null,
  pages = [{ items: [{ id: 1 }] }],
  transform,
} = {}) {
  return {
    id,
    destination,
    client: {
      auth: {
        hasAccess: jest.fn(() => hasAccess),
        getAuthorizationUrl: jest.fn(() => authUrl),
        reset: jest.fn(),
      },
      run: jest.fn(() => pages),
    },
    queryDef: { id: `${id}-query`, method: 'GET', buildRequest: () => ({}) },
    transform:
      transform ?? jest.fn((resultPages) => [['id'], ...resultPages.flatMap((p) => p.items.map((i) => [i.id]))]),
  };
}

describe('ApiService', () => {
  let spreadsheetApp;

  beforeEach(() => {
    spreadsheetApp = installGasStubs().SpreadsheetApp;
  });

  describe('setOrigin / getOrigin', () => {
    it('creates and retrieves a named range by destination name', () => {
      const range = { fake: 'range' };

      ApiService.setOrigin('MyDest', range);

      expect(ApiService.getOrigin('MyDest')).toBe(range);
    });

    it('returns undefined for a destination that was never set', () => {
      expect(ApiService.getOrigin('Nope')).toBeUndefined();
    });
  });

  describe('runJob', () => {
    it('runs the query, transforms the result, and writes it to its own destination', () => {
      const range = spreadsheetApp.getActiveSpreadsheet().getActiveCell();
      ApiService.setOrigin('DestA', range);
      const job = fakeJob({ id: 'job-a', destination: 'DestA' });

      ApiService.runJob(job, 'fake-script-id');

      expect(job.client.run).toHaveBeenCalledWith(job.queryDef, {});
      expect(job.transform).toHaveBeenCalled();
      // The original range gets cleared (its full prior footprint, not
      // just the new data's size); the actual values land in whatever
      // setDataRange returns, which becomes DestA's new bounds.
      expect(range.clear).toHaveBeenCalled();
      expect(ApiService.getOrigin('DestA').setValues).toHaveBeenCalledWith([['id'], [1]]);
      expect(spreadsheetApp.getActiveSpreadsheet().toast).toHaveBeenCalledWith(
        expect.stringContaining('DestA'),
        'job-a'
      );
    });

    it("resizes the destination named range to match what was actually written, so a shrinking result clears the previous run's leftover cells", () => {
      const range = spreadsheetApp.getActiveSpreadsheet().getActiveCell();
      ApiService.setOrigin('DestA', range);
      const job = fakeJob({ id: 'job-a', destination: 'DestA' });

      ApiService.runJob(job, 'fake-script-id');

      const resized = ApiService.getOrigin('DestA');
      expect(resized).not.toBe(range);
      expect(resized.setValues).toHaveBeenCalledWith([['id'], [1]]);
    });

    it('shows the sidebar instead of running when not authorized', () => {
      const job = fakeJob({
        id: 'job-b',
        destination: 'DestB',
        hasAccess: false,
        authUrl: 'https://example.com/auth',
      });

      ApiService.runJob(job, 'fake-script-id');

      expect(job.client.run).not.toHaveBeenCalled();
      expect(spreadsheetApp.getUi().showSidebar).toHaveBeenCalled();
    });

    it('throws a clear error if no origin is set for the destination', () => {
      const job = fakeJob({ id: 'job-c', destination: 'NoOriginSet' });

      expect(() => ApiService.runJob(job, 'fake-script-id')).toThrow(/no origin set/);
    });

    it('returns true on a genuine successful write', () => {
      ApiService.setOrigin('DestD', spreadsheetApp.getActiveSpreadsheet().getActiveCell());
      const job = fakeJob({ id: 'job-d', destination: 'DestD' });

      expect(ApiService.runJob(job, 'fake-script-id')).toBe(true);
    });

    it('returns false (not an exception) when bailing out for a not-yet-authorized connection', () => {
      const job = fakeJob({ id: 'job-e', destination: 'DestE', hasAccess: false, authUrl: 'https://example.com/auth' });

      expect(ApiService.runJob(job, 'fake-script-id')).toBe(false);
    });
  });

  describe('runJobs', () => {
    it('runs each job against its own destination independently', () => {
      ApiService.setOrigin('DestA', spreadsheetApp.getActiveSpreadsheet().getActiveCell());
      ApiService.setOrigin('DestB', spreadsheetApp.getActiveSpreadsheet().getActiveCell());
      const jobA = fakeJob({ id: 'job-a', destination: 'DestA' });
      const jobB = fakeJob({ id: 'job-b', destination: 'DestB', pages: [{ items: [{ id: 2 }] }] });

      const errors = ApiService.runJobs([jobA, jobB], 'fake-script-id');

      expect(errors).toEqual([]);
      expect(jobA.client.run).toHaveBeenCalled();
      expect(jobB.client.run).toHaveBeenCalled();
      expect(ApiService.getOrigin('DestA').setValues).toHaveBeenCalledWith([['id'], [1]]);
      expect(ApiService.getOrigin('DestB').setValues).toHaveBeenCalledWith([['id'], [2]]);
    });

    it("logs and continues past one job's failure without blocking the others", () => {
      ApiService.setOrigin('DestGood', spreadsheetApp.getActiveSpreadsheet().getActiveCell());
      const badJob = fakeJob({ id: 'job-bad', destination: 'DestMissing' });
      const goodJob = fakeJob({ id: 'job-good', destination: 'DestGood' });

      const errors = ApiService.runJobs([badJob, goodJob], 'fake-script-id');

      expect(errors).toHaveLength(1);
      expect(errors[0].id).toBe('job-bad');
      expect(goodJob.client.run).toHaveBeenCalled();
    });

    it('calls onJobComplete once per job with its actual success/failure/not-authorized outcome', () => {
      ApiService.setOrigin('DestGood', spreadsheetApp.getActiveSpreadsheet().getActiveCell());
      const goodJob = fakeJob({ id: 'job-good', destination: 'DestGood' });
      const badJob = fakeJob({ id: 'job-bad', destination: 'DestMissing' });
      const unauthorizedJob = fakeJob({ id: 'job-unauth', destination: 'DestUnauth', hasAccess: false });
      const onJobComplete = jest.fn();

      ApiService.runJobs([goodJob, badJob, unauthorizedJob], 'fake-script-id', onJobComplete);

      expect(onJobComplete).toHaveBeenCalledWith(goodJob, true);
      expect(onJobComplete).toHaveBeenCalledWith(badJob, false);
      expect(onJobComplete).toHaveBeenCalledWith(unauthorizedJob, false);
      expect(onJobComplete).toHaveBeenCalledTimes(3);
    });
  });
});
