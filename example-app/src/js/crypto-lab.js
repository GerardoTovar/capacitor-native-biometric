import { registerPlugin } from '@capacitor/core';
import { getLabValiditySeconds, runCryptoLabOperation, normalizeCryptoLabError } from './crypto-lab-operations.js';
import { runPlatformCryptoProbe } from './platform-crypto-probe.js';

const platformProbe = registerPlugin('PlatformCryptoProbe');

const MODES = [
  { id: 'hybrid', title: 'RSA + AES / per-operation', description: 'Public-key write; biometric-bound RSA unwrap on read.' },
  { id: 'symmetric', title: 'AES / per-operation', description: 'Biometric-bound AES write and read using protected credentials.' },
  {
    id: 'timed',
    title: 'AES / 5-second authorization window (experiment)',
    description: 'Independent dummy key. Keystore may reuse a recent strong authentication without a new prompt. Not equivalent to per-operation protection.',
  },
];
const OPERATIONS = ['save', 'read', 'delete'];

export function createCryptoLab({ native, accessControl, platform }) {
  const section = document.createElement('section');
  section.className = 'section';
  section.innerHTML = `
    <h2>Android cryptographic research lab</h2>
    <p>9.0.3 research build. Fixed dummy values only. The first two cases retain per-operation
      authorization (duration 0). The third is a separate, opt-in 5-second authorization experiment.
      No automatic fallback or migration between modes. The platform control uses a fresh native
      Android key and the framework prompt, independently of Capgo's biometric implementation.</p>
    <fieldset>
      <legend>Physical test</legend>
      <label for="crypto-lab-modality">Intended modality (manual label, not sensor detection)</label>
      <select id="crypto-lab-modality">
        <option value="unspecified">Unspecified</option>
        <option value="face">Face</option>
        <option value="fingerprint">Fingerprint</option>
        <option value="cancel">Cancel prompt</option>
        <option value="none">No new authentication (timed reuse test)</option>
      </select>
      <div data-cases></div>
    </fieldset>
    <p data-status role="status" aria-live="polite"></p>
    <label for="crypto-lab-history">Sanitized history (copy before closing the app)</label>
    <textarea id="crypto-lab-history" rows="12" readonly style="width:100%;box-sizing:border-box;"></textarea>
    <button type="button" class="button" data-select>Select history</button>
    <button type="button" class="button" data-clear>Clear history</button>
  `;
  const cases = section.querySelector('[data-cases]');
  const fieldset = section.querySelector('fieldset');
  const modality = section.querySelector('#crypto-lab-modality');
  const status = section.querySelector('[data-status]');
  const history = section.querySelector('#crypto-lab-history');
  const clear = section.querySelector('[data-clear]');
  const entries = [];
  let busy = false;

  function renderHistory() {
    history.value = JSON.stringify({ schema: 2, platform, entries }, null, 2);
  }

  async function run(mode, operation) {
    if (busy || platform !== 'android') return;
    const intendedModality = modality.value;
    busy = true;
    fieldset.disabled = true;
    clear.disabled = true;
    // Temporarily prevent interactions with the legacy tester while this prompt is active.
    const siblings = Array.from(section.parentElement?.children ?? []).filter((element) => element !== section);
    const previousInert = siblings.map((element) => element.inert);
    siblings.forEach((element) => { element.inert = true; });
    status.textContent = mode + ' / ' + operation + ' in progress';
    const start = performance.now();
    try {
      let result;
      try {
        result = mode === 'platform'
          ? await runPlatformCryptoProbe(platformProbe, operation)
          : await runCryptoLabOperation(native, accessControl, mode, operation);
      } catch (error) {
        result = normalizeCryptoLabError(error);
      }
      const entry = {
        timestamp: new Date().toISOString(),
        mode,
        operation,
        intendedModality,
        authValidityDurationSeconds: mode === 'platform'
          ? (operation === 'encrypt' ? 0 : null)
          : getLabValiditySeconds(mode),
        durationMs: Math.round(performance.now() - start),
        ...result,
      };
      entries.unshift(entry);
      if (entries.length > 100) entries.pop();
      renderHistory();
      status.textContent = mode + ' / ' + operation + ': ' + result.outcome +
        (result.code ? ' (code ' + result.code + ')' : '') +
        (result.category ? ' — ' + result.category : '') +
        (result.phase ? ' (' + result.phase + ')' : '');
    } finally {
      siblings.forEach((element, index) => { element.inert = previousInert[index]; });
      fieldset.disabled = false;
      clear.disabled = false;
      busy = false;
    }
  }

  for (const mode of MODES) {
    const group = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = mode.title;
    const description = document.createElement('p');
    description.textContent = mode.description;
    group.append(title, description);
    for (const operation of OPERATIONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button';
      button.textContent = operation === 'read' ? 'Read and compare' : operation === 'save' ? 'Save dummy data' : 'Delete dummy data';
      button.addEventListener('click', () => { void run(mode.id, operation); });
      group.appendChild(button);
    }
    cases.appendChild(group);
  }
  const control = document.createElement('div');
  const controlTitle = document.createElement('h3');
  controlTitle.textContent = 'Android platform control (without Capgo / AndroidX biometrics)';
  const controlDescription = document.createElement('p');
  controlDescription.textContent = 'Android 11+. Verify strong biometrics or encrypt fixed dummy bytes using a fresh, per-use Android Keystore key. No stored data.';
  control.append(controlTitle, controlDescription);
  for (const [operation, label] of [
    ['verify', 'Platform verify strong'],
    ['encrypt', 'Platform AES encrypt'],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.textContent = label;
    button.addEventListener('click', () => { void run('platform', operation); });
    control.appendChild(button);
  }
  cases.appendChild(control);

  section.querySelector('[data-select]').addEventListener('click', () => { history.focus(); history.select(); });
  clear.addEventListener('click', () => {
    if (busy) return;
    entries.length = 0;
    renderHistory();
  });
  if (platform !== 'android') {
    fieldset.disabled = true;
    status.textContent = 'Run this research lab on a physical Android device. Web and iOS do not test these Android key paths.';
  } else {
    status.textContent = 'Ready. Choose a modality and run one operation at a time.';
  }
  renderHistory();
  return section;
}
