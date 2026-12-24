// Uses a fresh browser profile and synthetic data; never visits the live site.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
process.chdir(root);
const webRoot = path.join(root, 'public');
fs.mkdirSync('test-artifacts', { recursive: true });
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(webRoot + path.sep) || pathname.split('/').some(p => p.startsWith('.') && p !== '.well-known')) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(body);
  });
});
server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  let failed = false;
  try {
    for (const script of ['regression.cjs', 'attachment-regression.cjs', 'security-smoke.cjs', 'idle-recovery.cjs', 'release-update.cjs', 'ui-audit.cjs', 'labour-audit.cjs', 'xss-canary.cjs', 'diagnostics-redaction.cjs', 'backup-restore.cjs', 'reconciliation.cjs', 'venue-details.cjs', 'menu-meals.cjs', 'audit-441.cjs', 'toast-undo.cjs', 'counter-planning.cjs', 'payment-schedule.cjs', 'shared-bills.cjs', 'labour-no-duplicates.cjs', 'shared-labour.cjs', 'order-versions.cjs', 'guest-counts.cjs', 'function-sheet.cjs', 'supplier-bills.cjs', 'bill-payments.cjs', 'settlement.cjs', 'books-check.cjs', 'ui-polish.cjs', 'money-fixes.cjs', 'quotes.cjs', 'menu-library.cjs', 'db-compat.cjs', 'learning.cjs', 'quote-pdf.cjs', 'meal-services.cjs', 'meal-services-compat.cjs', 'start-screen.cjs', 'meal-menu-ui.cjs', 'home-navigation.cjs', 'menu-approval.cjs', 'client-documents.cjs', 'service-orders.cjs', 'home-shortcuts.cjs', 'vendor-reminders.cjs', 'vendors-landing.cjs', 'guest-registration.cjs', 'menu-sourcing.cjs', 'purchase-link-integrity.cjs', 'owner-feedback-4282.cjs', 'billing-population.cjs', 'encrypted-backup.cjs', 'desktop-package.cjs', 'drive-backup.cjs', 'backup-recovery.cjs', 'local-dates.cjs', 'event-unsaved-guard.cjs', 'form-errors-a11y.cjs', 'report-periods.cjs', 'menu-name-escape.cjs', 'vendor-chip-wrap.cjs', 'sw-cache-cleanup.cjs', 'readable-selects.cjs', 'full-event-fixes.cjs', 'encrypted-safety-copy.cjs', 'order-recon-fixes.cjs', 'milestone-kept.cjs', 'per-plate-guests.cjs', 'phone-findings.cjs', 'phone-ux.cjs', 'order-vendors.cjs', 'owner-issues-4324.cjs', 'audit-102.cjs', 'labour-contractors.cjs', 'update-from-4313.cjs', 'money-golden.cjs', 'usual-items.cjs', 'meal-headings.cjs', 'ice-milk.cjs', 'today.cjs', 'dish-sourcing.cjs', 'breakfast-templates.cjs', 'cost-gaps.cjs', 'repeat-bill.cjs', 'contractors.cjs', 'job-labour.cjs', 'whats-new.cjs', 'cook-assignments.cjs', 'multi-item-orders.cjs', 'bill-match.cjs', 'easier-entry.cjs', 'closure-report.cjs', 'pending-work.cjs', 'quick-event.cjs', 'hinglish.cjs', 'nl-understand.cjs', 'type-entry.cjs', 'voice-mic.cjs', 'voice-corpus.cjs', 'event-picker-labels.cjs', 'menu-orders-tabs.cjs', 'client-extras.cjs', 'labour-orders-621.cjs', 'money-622.cjs', 'design-system.cjs', 'part-outsourced-631.cjs', 'review-632.cjs', 'labour-orders-640.cjs', 'labour-plan-unit.cjs', 'labour-money.cjs', 'labour-plan-rollback.cjs', 'labour-orders-650.cjs', 'labour-stage3.cjs', 'labour-cd653.cjs', 'labour-stage4.cjs', 'labour-cache.cjs', 'labour-cd654.cjs', 'hindi-cook-menu.cjs', 'order-ux-661.cjs', 'message-words-662.cjs', 'labour-overview-670.cjs', 'add-workers-670.cjs', 'add-cook-670.cjs', 'reply-670.cjs', 'fixes-671.cjs', 'simple-entry-680.cjs', 'money-682.cjs', 'ten-caterers-685.cjs', 'simple-labour-690.cjs', 'unfinished-voice-610.cjs']) {
      const code = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(__dirname, script)], { cwd: root,
          env: { ...process.env, TEST_BASE_URL: base }, stdio: 'inherit', windowsHide: true });
        child.once('error', reject); child.once('exit', resolve);
      });
      if (code !== 0) failed = true;
    }
  } catch (e) { console.error(e); failed = true; }
  finally { server.close(); process.exitCode = failed ? 1 : 0; }
});
