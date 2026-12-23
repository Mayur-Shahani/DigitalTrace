# DigitalTrace individual-visit exporter

The source of the existing Quick Chrome History Export extension is not
present in this repository (only its Chrome Web Store link is referenced),
so it cannot be modified in place here. `exporter.js` is the compatible
integration unit for that extension: merge `collectVisitEvents()` and
`visitEventsToCsv()` into its existing export button/workflow.

For verification, this folder can also be loaded unpacked from
`chrome://extensions` with Developer mode enabled.

It uses:

1. `chrome.history.search()` to find visited URLs.
2. `chrome.history.getVisits({ url })` for every URL to obtain one
   `VisitItem` per actual visit.
3. Each row's real `visitTime`, unique `visitId`, referring visit and
   transition in the CSV.

CSV example:

```csv
url,title,visit_time,visit_id,referring_visit_id,transition,record_type
https://example.com/,Example,2026-12-23T09:00:00.000Z,101,,typed,visit_event
https://example.com/,Example,2026-12-23T14:00:00.000Z,102,101,link,visit_event
```

Only the `history` permission is requested. Export stays on the user's
device until they choose to upload the CSV to DigitalTrace.
