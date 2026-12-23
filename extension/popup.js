import { collectVisitEvents, visitEventsToCsv } from './exporter.js';

const button = document.querySelector('#export');
const status = document.querySelector('#status');
const range = document.querySelector('#range');

button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Reading individual visits...';

    try {
        const days = Number(range.value);
        const events = await collectVisitEvents(chrome, {
            startTime: days ? Date.now() - days * 24 * 60 * 60 * 1000 : 0
        });
        const blob = new Blob([visitEventsToCsv(events)], {
            type: 'text/csv;charset=utf-8'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'digitaltrace-individual-visits.csv';
        link.click();
        URL.revokeObjectURL(url);
        status.textContent = `Exported ${events.length} individual visits.`;
    } catch (error) {
        status.textContent = `Export failed: ${error.message}`;
    } finally {
        button.disabled = false;
    }
});
