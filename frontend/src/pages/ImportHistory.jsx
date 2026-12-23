import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    CheckCircle,
    Download,
    ExternalLink,
    ShieldCheck,
    UploadCloud
} from 'lucide-react';
import api from '../services/api';
import { getUserProfile } from '../services/authService';

const STEPS = [
    'Choose browser',
    'Get export tool',
    'Install',
    'Export',
    'Upload',
    'Complete'
];

const STORE_LINKS = {
    chrome: 'https://chromewebstore.google.com/search/browser%20history%20export%20CSV',
    edge: 'https://microsoftedge.microsoft.com/addons/search/browser%20history%20export%20CSV'
};

function ImportHistory() {
    const [userId, setUserId] = useState(null);
    const [browser, setBrowser] = useState('');
    const [step, setStep] = useState(0);
    const [selectedFile, setSelectedFile] = useState(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [errorDetails, setErrorDetails] = useState([]);
    const [result, setResult] = useState(null);
    const fileInputRef = useRef(null);

    useEffect(() => {
        let cancelled = false;

        const loadAccountImportState = async () => {
            try {
                const profile = await getUserProfile();

                if (cancelled) return;

                if (profile?.id === undefined || profile?.id === null) {
                    throw new Error('Account ID is missing.');
                }

                const accountId = String(profile.id);
                const savedBrowser = sessionStorage.getItem(`importBrowser:${accountId}`) || '';
                const savedStep = Number(sessionStorage.getItem(`importStep:${accountId}`) || 0);
                const savedResult = sessionStorage.getItem(`importResult:${accountId}`);

                let parsedResult = null;

                if (savedResult) {
                    try {
                        parsedResult = JSON.parse(savedResult);
                    } catch {
                        sessionStorage.removeItem(`importResult:${accountId}`);
                    }
                }

                sessionStorage.removeItem('importBrowser');
                sessionStorage.removeItem('importStep');
                sessionStorage.removeItem('importResult');

                setBrowser(savedBrowser);
                setStep(Number.isInteger(savedStep) && savedStep >= 0 && savedStep <= 5 ? savedStep : 0);
                setResult(parsedResult);
                setUserId(accountId);
            } catch (loadError) {
                if (!cancelled) {
                    setError(loadError.response?.data?.message || 'Unable to verify your account. Please sign in again.');
                }
            }
        };

        loadAccountImportState();

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (userId === null) return;
        const key = `importBrowser:${userId}`;
        if (browser) sessionStorage.setItem(key, browser);
        else sessionStorage.removeItem(key);
    }, [browser, userId]);

    useEffect(() => {
        if (userId === null) return;
        sessionStorage.setItem(`importStep:${userId}`, String(step));
    }, [step, userId]);

    useEffect(() => {
        if (userId === null) return;
        const key = `importResult:${userId}`;
        if (result !== null) sessionStorage.setItem(key, JSON.stringify(result));
        else sessionStorage.removeItem(key);
    }, [result, userId]);
    const selectBrowser = (value) => {
        setBrowser(value);
        setError('');
    };

    const validateFile = (file) => {
        setError('');
        setErrorDetails([]);

        if (!file) {
            setSelectedFile(null);
            return;
        }

        if (!file.name.toLowerCase().endsWith('.csv')) {
            setSelectedFile(null);
            setError('Please select a CSV file.');
            return;
        }

        if (file.size > 4 * 1024 * 1024) {
            setSelectedFile(null);
            setError('File size must not exceed 4 MB.');
            return;
        }

        setSelectedFile(file);
    };

    const handleDrop = (event) => {
        event.preventDefault();
        validateFile(event.dataTransfer.files?.[0]);
    };

    const uploadFile = async (event) => {
        event.preventDefault();

        if (!selectedFile || uploading) {
            return;
        }

        if (userId === null) {
            setError('Unable to verify your account. Please wait or sign in again.');
            return;
        }

        setUploading(true);
        setError('');
        setErrorDetails([]);

        try {
            const formData = new FormData();
            formData.append('file', selectedFile);
            const response = await api.post('/history/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            setResult(response.data);
            setStep(5);
            setSelectedFile(null);
        } catch (uploadError) {
            if (uploadError.response?.status === 401) {
                setError('Your session has expired. Sign in again and return to this page.');
            } else {
                setError(uploadError.response?.data?.message || 'Unable to upload the file. Check your connection and try again.');
            }
            setErrorDetails(
                Array.isArray(uploadError.response?.data?.errors)
                    ? uploadError.response.data.errors
                    : []
            );
        } finally {
            setUploading(false);
        }
    };

    const next = () => {
        if (step === 0 && !browser) {
            setError('Choose Chrome or Edge to continue.');
            return;
        }
        setError('');
        setStep((current) => Math.min(current + 1, 5));
    };

    const back = () => {
        setError('');
        setStep((current) => Math.max(current - 1, 0));
    };

    const storeName = browser === 'edge' ? 'Microsoft Edge Add-ons' : 'Chrome Web Store';

    return (
        <div className="dashboard-page import-guide">
            <div className="page-header">
                <div>
                    <h1>Import Your Browser History</h1>
                    <p>Get a CSV, validate it, and upload it to DigitalTrace.</p>
                </div>
            </div>

            <div className="import-progress" aria-label="Import progress">
                {STEPS.map((label, index) => (
                    <div
                        key={label}
                        className={[
                            'import-step',
                            index === step ? 'active' : '',
                            index < step ? 'complete' : ''
                        ].filter(Boolean).join(' ')}
                    >
                        <span>{index < step ? <CheckCircle size={16} /> : index + 1}</span>
                        <small>{label}</small>
                    </div>
                ))}
            </div>

            <section className="dashboard-panel import-panel">
                {step === 0 && (
                    <div className="import-browser-step">
                        <div className="import-section-heading">
                            <span className="import-eyebrow">Step 1</span>
                            <h2>Which browser do you use?</h2>
                            <p>Select the browser that contains the history you want to analyze.</p>
                        </div>

                        <div className="browser-options" role="radiogroup" aria-label="Browser">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={browser === 'chrome'}
                                className={`browser-option chrome ${browser === 'chrome' ? 'selected' : ''}`}
                                onClick={() => selectBrowser('chrome')}
                            >
                                <span className="browser-mark chrome-mark">C</span>
                                <strong>Google Chrome</strong>
                                <small>Chromium browser</small>
                            </button>
                            <button
                                type="button"
                                role="radio"
                                aria-checked={browser === 'edge'}
                                className={`browser-option edge ${browser === 'edge' ? 'selected' : ''}`}
                                onClick={() => selectBrowser('edge')}
                            >
                                <span className="browser-mark edge-mark">E</span>
                                <strong>Microsoft Edge</strong>
                                <small>Chromium browser</small>
                            </button>
                        </div>

                        {error && <p className="import-inline-error"><AlertCircle size={16} /> {error}</p>}
                    </div>
                )}

                {step === 1 && (
                    <div>
                        <span className="import-eyebrow">Step 2</span>

                        {browser === 'chrome' ? (
                            <>
                                <h2>Install the Recommended Chrome Extension</h2>
                                <p className="import-lead">
                                    Use Quick Chrome History Export to export your Chrome browsing history as a CSV file for DigitalTrace.
                                </p>

                                <div className="import-check-list">
                                    <p><CheckCircle size={17} /> Website URL</p>
                                    <p><CheckCircle size={17} /> Visit date and time</p>
                                    <p><CheckCircle size={17} /> Page title</p>
                                    <p><CheckCircle size={17} /> Visit count and typed count</p>
                                    <p><CheckCircle size={17} /> Transition type</p>
                                </div>

                                <a
                                    className="store-link"
                                    href="https://chromewebstore.google.com/detail/quick-chrome-history-expo/acjbkgbpefalkaebgodhnbdgjbignonj"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <Download size={18} />
                                    Download Quick Chrome History Export
                                    <ExternalLink size={16} />
                                </a>

                                <ol className="import-instructions">
                                    <li><strong>Open the official link.</strong><span>Visit the extension's Chrome Web Store page.</span></li>
                                    <li><strong>Review the listing.</strong><span>Check the extension name, publisher, permissions, and privacy information.</span></li>
                                    <li><strong>Install the extension.</strong><span>Click Add to Chrome if you are comfortable with the requested permissions.</span></li>
                                    <li><strong>Continue to Step 3.</strong><span>Next, you will configure the extension and export your browsing history.</span></li>
                                </ol>
                            </>
                        ) : (
                            <>
                                <h2>Find a history export tool</h2>
                                <p className="import-lead">
                                    Search the official {storeName} and check the listing and permissions before choosing a tool:
                                </p>
                                <ul className="import-check-list">
                                    <li><CheckCircle size={17} /> confirms it can export browser history</li>
                                    <li><CheckCircle size={17} /> confirms CSV export is available</li>
                                    <li><CheckCircle size={17} /> confirms the CSV includes URLs and visit timestamps</li>
                                    <li><CheckCircle size={17} /> review requested permissions and install only if comfortable with them</li>
                                </ul>
                                <a
                                    className="store-link"
                                    href={STORE_LINKS[browser]}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <ExternalLink size={18} />
                                    Search official {storeName}
                                </a>
                            </>
                        )}

                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Review before installing</strong>
                                <p>Browsing history can contain sensitive personal activity. Review the publisher, permissions, and privacy information before installing an extension.</p>
                            </div>
                        </div>
                    </div>
                )}
                {step === 2 && (
                    <div>
                        <span className="import-eyebrow">Step 3</span>
                        <h2>Open and Configure the Extension</h2>

                        <p className="import-lead">
                            After installing Quick Chrome History Export, follow these instructions:
                        </p>

                        <ol className="import-instructions">
                            <li>
                                <strong>Open the extension.</strong>
                                <span>Click the Extensions (puzzle) icon in your Chrome toolbar and select Quick Chrome History Export.</span>
                            </li>
                            <li>
                                <strong>Choose your history range.</strong>
                                <span>Under How far back?, select the browsing history period you want to export.</span>
                            </li>
                        </ol>

                        <ul className="import-check-list">
                            <li><CheckCircle size={17} /> Last day</li>
                            <li><CheckCircle size={17} /> Last week</li>
                            <li><CheckCircle size={17} /> Last month</li>
                            <li><CheckCircle size={17} /> Forever</li>
                        </ul>

                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Understand the Forever option</strong>
                                <p>Forever exports all history still available in your Chrome browser. Chrome may automatically remove older browsing history, so this does not guarantee lifetime records.</p>
                            </div>
                        </div>

                        <p className="import-lead">
                            Once you have selected your preferred history range, continue to Step 4 to download your history as a CSV file.
                        </p>
                    </div>
                )}
                {step === 3 && (
                    <div>
                        <span className="import-eyebrow">Step 4</span>
                        <h2>Export and Download Your CSV File</h2>

                        <ol className="import-instructions">
                            <li>
                                <strong>Click Download as CSV.</strong>
                                <span>After selecting your history range, click the Download as CSV button in Quick Chrome History Export.</span>
                            </li>
                            <li>
                                <strong>Wait for the download.</strong>
                                <span>The CSV file should be saved to your computer's Downloads folder.</span>
                            </li>
                            <li>
                                <strong>Locate your file.</strong>
                                <span>Open Chrome Downloads using Ctrl + J, then locate the exported CSV.</span>
                            </li>
                            <li>
                                <strong>Check the file.</strong>
                                <span>Confirm that it contains browsing URLs, dates, times and page titles before continuing.</span>
                            </li>
                        </ol>

                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Important</strong>
                                <ul>
                                    <li>Select CSV, not JSON or XLSX.</li>
                                    <li>If the extension displays a payment prompt, do not purchase automatically. Pause and check the displayed options first.</li>
                                    <li>Keep the downloaded CSV file unchanged for the next step.</li>
                                </ul>
                            </div>
                        </div>
                    </div>
                )}
                {step === 4 && (
                    <form onSubmit={uploadFile}>
                        <span className="import-eyebrow">Step 5</span>
                        <h2>Upload Your CSV to DigitalTrace</h2>
                        <p className="import-lead">CSV only - maximum 4 MB - maximum 50,000 rows</p>
                        <div className="csv-format-note">
                            <strong>Before uploading</strong>
                            <ol>
                                <li>Select the CSV file downloaded in Step 4.</li>
                                <li>Make sure it contains a URL column and either a Visit Time column or both Date and Time columns. Title is optional. Accurate hourly analytics require one row per visit with visit_id and record_type=visit_event; older Visit Count files import as legacy aggregates.</li>
                                <li>Make sure the file is no larger than 4 MB.</li>
                                <li>Click Upload and Analyze and wait for processing to finish.</li>
                                <li>Review your import summary. If an error appears, follow the displayed instructions.</li>
                            </ol>
                        </div>

                        <div
                            className="import-dropzone"
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={handleDrop}
                            onClick={() => fileInputRef.current?.click()}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    fileInputRef.current?.click();
                                }
                            }}
                        >
                            <UploadCloud size={38} />
                            <strong>Choose or drop a CSV file</strong>
                            <span>{selectedFile ? selectedFile.name : 'Existing upload functionality is used securely'}</span>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".csv,text/csv"
                                hidden
                                onChange={(event) => validateFile(event.target.files?.[0])}
                            />
                        </div>

                        <div className="csv-format-note">
                            <strong>Required headers</strong>
                            <p><code>URL</code> and either <code>Visit Time</code> or both <code>Date</code> and <code>Time</code>. <code>Title</code> is optional. For accurate hourly analytics use the individual-visit format with <code>visit_id</code> and <code>record_type=visit_event</code> (one row per visit). Older aggregate files with <code>Visit Count</code> still import as legacy data and are excluded from hourly totals.</p>
                        </div>

                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Private to your account</strong>
                                <p>Your uploads and browsing records are associated with your account and visible only to you.</p>
                            </div>
                        </div>

                        {error && (
                            <div className="error-message">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                        )}
                        {errorDetails.length > 0 && (
                            <ul className="upload-errors">
                                {errorDetails.map((detail, index) => <li key={index}>{detail}</li>)}
                            </ul>
                        )}

                        <button type="submit" className="primary-button import-upload-button" disabled={!selectedFile || uploading}>
                            {uploading ? 'Uploading...' : 'Upload and Analyze'}
                        </button>
                        <Link className="sample-link" to="/upload">
                            <Download size={16} /> Open the existing upload page or download a sample
                        </Link>
                    </form>
                )}

                {step === 5 && result && (
                    <div className="import-success">
                        <div className="success-icon"><CheckCircle size={42} /></div>
                        <span className="import-eyebrow">Import complete</span>
                        <h2>Browser history imported</h2>
                        <p>{result.message}</p>
                        <div className="success-stats">
                            <div><strong>{result.total_records}</strong><span>Total rows</span></div>
                            <div><strong>{result.imported_records}</strong><span>Imported</span></div>
                            <div><strong>{result.duplicates}</strong><span>Duplicates skipped</span></div>
                        </div>
                        <div className="success-actions">
                            <Link className="primary-button" to="/">Dashboard</Link>
                            <Link className="secondary-button" to="/analytics">Analytics</Link>
                            <Link className="secondary-button" to="/history">Browsing History</Link>
                        </div>
                    </div>
                )}

                {step < 5 && (
                    <div className="import-navigation">
                        <button type="button" className="secondary-button" onClick={back} disabled={step === 0}>
                            <ArrowLeft size={17} /> Back
                        </button>
                        {step < 4 && (
                            <button type="button" className="primary-button" onClick={next}>
                                Next <ArrowRight size={17} />
                            </button>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}

export default ImportHistory;
