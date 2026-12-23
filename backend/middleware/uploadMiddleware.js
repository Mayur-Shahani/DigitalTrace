
const multer = require('multer');
const path = require('path');

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();

    const allowedMimeTypes = [
        'text/csv',
        'text/plain',
        'application/csv',
        'application/vnd.ms-excel',
        'application/octet-stream'
    ];

    if (
        extension === '.csv' &&
        allowedMimeTypes.includes(file.mimetype)
    ) {
        cb(null, true);
    } else {
        cb(new Error('Only valid CSV files are allowed'));
    }
};

function single(field) {
    return async (req, res, next) => {
        try {
            const { getSystemSettings } = require('../services/systemSettingsService');
            const settings = await getSystemSettings();

            const middleware = multer({
                storage,
                fileFilter,
                limits: {
                    fileSize: settings.maxUploadSizeMb * 1024 * 1024,
                    files: 1
                }
            }).single(field);

            middleware(req, res, (error) => {
                if (error && error.code === 'LIMIT_FILE_SIZE') {
                    error.uploadLimitMb = settings.maxUploadSizeMb;
                }
                next(error);
            });
        } catch (error) {
            next(error);
        }
    };
}

module.exports = { single };
