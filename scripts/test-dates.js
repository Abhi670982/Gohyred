const { extractGovtJobDates, formatGovtDate, parseGovtDate } = require('./src/lib/govt-jobs-utils');

const job = {
  title: "TMB Job",
  extracted_json: {
    dates: [
      "Application Opening Date : 23 September 2026",
      "Application Closing Date : 7 October 2026"
    ]
  }
};

console.log(extractGovtJobDates(job));
