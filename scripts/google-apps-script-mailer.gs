/**
 * Ceylonix Drive — Google Apps Script HTTPS Mailer
 *
 * Deploy via https://script.google.com:
 * 1. Create a New Project and paste this entire script.
 * 2. Click Deploy -> New deployment -> Web app.
 * 3. Execute as: Me (your Gmail account)
 * 4. Who has access: Anyone
 * 5. Copy the Web app URL into EMAIL_WEBHOOK_URL in .env / Railway variables.
 */
const WEBHOOK_SECRET = 'ceylonix-mail-secret-2026';

function doPost(e) {
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (WEBHOOK_SECRET && payload.secret !== WEBHOOK_SECRET) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'Invalid webhook secret' })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (!payload.to || !payload.subject) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'Missing required fields: to, subject' })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    MailApp.sendEmail({
      to: String(payload.to),
      subject: String(payload.subject),
      body: String(payload.text || ''),
      htmlBody: String(payload.html || payload.text || ''),
      name: String(payload.senderName || 'Ceylonix Drive'),
    });

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
