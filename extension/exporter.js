// Compatible individual-visit exporter for DigitalTrace.
//
// The existing Quick Chrome History Export source is not in this
// repository, so this module is the smallest integration unit to merge
// into that extension (and can also be loaded unpacked for testing).
// chrome.history.search() returns aggregated HistoryItems, therefore
// every URL is expanded with chrome.history.getVisits(), which returns
// one VisitItem per actual visit with its own visitTime and visitId.

export const CSV_HEADERS = [
    'url',
    'title',
    'visit_time',
    'visit_id',
    'referring_visit_id',
    'transition',
    'record_type'
];

export function escapeCsvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);

    // Prevent spreadsheet formula execution from page titles.
    if (/^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }

    return /[",\r\n]/.test(text)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
}

export function visitEventsToCsv(events) {
    const rows = events.map((event) => [
        event.url,
        event.title || '',
        new Date(event.visitTime).toISOString(),
        event.visitId,
        event.referringVisitId || '',
        event.transition || '',
        'visit_event'
    ].map(escapeCsvCell).join(','));

    return [CSV_HEADERS.join(','), ...rows].join('\r\n') + '\r\n';
}

export async function collectVisitEvents(chromeApi, options = {}) {
    const startTime = options.startTime ?? 0;
    const endTime = options.endTime ?? Date.now();
    const maxResults = options.maxResults ?? 100000;
    const concurrency = options.concurrency ?? 25;

    const historyItems = await chromeApi.history.search({
        text: '',
        startTime,
        endTime,
        maxResults
    });

    const eventsByVisitId = new Map();
    let cursor = 0;

    async function worker() {
        while (cursor < historyItems.length) {
            const item = historyItems[cursor];
            cursor += 1;

            if (!item.url || !/^https?:\/\//i.test(item.url)) {
                continue;
            }

            const visits = await chromeApi.history.getVisits({ url: item.url });

            for (const visit of visits) {
                if (
                    visit.visitTime < startTime ||
                    visit.visitTime > endTime ||
                    eventsByVisitId.has(String(visit.visitId))
                ) {
                    continue;
                }

                eventsByVisitId.set(String(visit.visitId), {
                    url: item.url,
                    title: item.title || '',
                    visitTime: visit.visitTime,
                    visitId: String(visit.visitId),
                    referringVisitId: visit.referringVisitId
                        ? String(visit.referringVisitId)
                        : '',
                    transition: visit.transition || ''
                });
            }
        }
    }

    await Promise.all(
        Array.from(
            { length: Math.min(concurrency, Math.max(historyItems.length, 1)) },
            () => worker()
        )
    );

    return [...eventsByVisitId.values()]
        .sort((a, b) => a.visitTime - b.visitTime);
}
