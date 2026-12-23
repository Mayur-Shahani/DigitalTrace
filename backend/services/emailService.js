const { Resend } = require('resend');

async function sendPasswordResetOtp({ to, otp }) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;

    if (!apiKey || !from) {
        throw new Error('Email service configuration is incomplete.');
    }

    if (
        typeof to !== 'string' ||
        typeof otp !== 'string' ||
        !/^\d{6}$/.test(otp)
    ) {
        throw new Error('Invalid password reset email details.');
    }

    const resend = new Resend(apiKey);

    const { data, error } = await resend.emails.send({
        from,
        to: [to],
        subject: 'Your DigitalTrace password reset code',
        text: `Your DigitalTrace password reset code is ${otp}. It expires in 5 minutes. If you did not request this, you can ignore this email.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; color: #172033;">
                <h2>DigitalTrace password reset</h2>
                <p>Use the following code to reset your password:</p>
                <div style="font-size: 30px; font-weight: bold; letter-spacing: 8px; padding: 18px 0;">
                    ${otp}
                </div>
                <p>This code expires in 5 minutes.</p>
                <p>If you did not request a password reset, you can ignore this email.</p>
            </div>
        `
    });

    if (error) {
        throw new Error('Resend could not send the password reset email.');
    }

    return data;
}

module.exports = { sendPasswordResetOtp };
