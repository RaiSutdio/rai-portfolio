/**
 * Rai Web Studio lead capture — Google Apps Script
 * Create a Google Sheet, open Extensions > Apps Script, and paste this code.
 * In Project Settings > Script Properties add:
 * SPREADSHEET_ID = your Google Sheet ID
 * WEBHOOK_SECRET = a long random secret (same as Cloudflare LEAD_WEBHOOK_SECRET)
 * Deploy > New deployment > Web app; Execute as Me; access Anyone.
 * Copy the Web app URL into Cloudflare SHEETS_WEBHOOK_URL.
 */
function doPost(e) {
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty("WEBHOOK_SECRET");
    const spreadsheetId = props.getProperty("SPREADSHEET_ID");
    if (!expectedSecret || payload.secret !== expectedSecret) return json({ success: false, error: "Unauthorized" });
    if (!spreadsheetId || !payload.lead) return json({ success: false, error: "Missing configuration" });

    const ss = SpreadsheetApp.openById(spreadsheetId);
    let sheet = ss.getSheetByName("Leads");
    if (!sheet) sheet = ss.insertSheet("Leads");
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["Received at", "Name", "Business", "Project", "Platform", "Features", "Timeline", "Budget", "Contact preference", "Email", "Phone", "Summary", "Status"]);
      sheet.setFrozenRows(1);
    }
    const lead = payload.lead;
    sheet.appendRow([
      new Date(), safeCell(lead.name), safeCell(lead.business_type), safeCell(lead.project_type),
      safeCell(lead.platform), safeCell(lead.features), safeCell(lead.timeline), safeCell(lead.budget),
      safeCell(lead.contact_preference), safeCell(lead.email), safeCell(lead.phone), safeCell(lead.summary), "New"
    ]);
    return json({ success: true });
  } catch (err) {
    console.error(err);
    return json({ success: false, error: "Server error" });
  }
}
function safeCell(value) {
  const text = String(value || "").slice(0, 1000);
  return /^[=+@-]/.test(text) ? "'" + text : text;
}
function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
