// Opens the detailed labour sheet the way a person does (6.9.0): on an event with nothing in it the button sits behind + Add.
// Real clicks, so Playwright waits for the page to settle first; a scripted click can hit the hidden button of the event opened before.
module.exports = async p => {
  await p.waitForSelector('#tab-evdetail.active');
  const b = p.locator('[data-action="lab-edit"]').first();
  await b.waitFor({ state: 'attached' });
  if (!await b.isVisible()) await p.locator('[data-action="lab-new"]').first().click();
  await b.click();
};
