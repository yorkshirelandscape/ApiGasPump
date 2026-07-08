import { getDemoJobs } from '../demo/jobs.js';
import { ApiService } from './api_service.js';

// Demo/testbed only: this menu and the job list it runs against are
// illustrative wiring for this library, not real API integrations. A
// consuming project defines and owns its own jobs and menu.
function refreshApiData() {
  ApiService.runJobs(getDemoJobs());
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ApiGasPump Demo').addItem('Refresh API data', 'refreshApiData').addToUi();
}

export { onOpen, refreshApiData };
