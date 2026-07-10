import { getDemoJobs } from '../src/demo/jobs.js';
import { installGasStubs } from './gas-stubs.js';

describe('getDemoJobs', () => {
  beforeEach(() => {
    installGasStubs();
  });

  it('does not clobber a previously-set header value when the job list is rebuilt', () => {
    const headerJob1 = getDemoJobs().find((job) => job.id === 'demo-header-job');
    headerJob1.client.auth.setValue('my-secret');

    // Every menu action calls getDemoJobs() fresh - this must not
    // silently overwrite a value already stored via setValue()/the
    // Share/Import secret flow.
    const headerJob2 = getDemoJobs().find((job) => job.id === 'demo-header-job');

    expect(headerJob2.client.auth.getValue()).toBe('my-secret');
  });
});
